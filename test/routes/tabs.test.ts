import { beforeEach, describe, expect, it } from "bun:test";
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { applyTabsOp, routes, type TabsOp } from "../../src/routes/tabs.ts";

const fixtures = join(import.meta.dir, "../core/fixtures/classic");

let root: string;
let api: ReturnType<typeof routes>[string];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-tabs-"));
  await cp(fixtures, root, { recursive: true });
  api = routes(new Site(root))["/__pinedan/api/tabs"]!;
});

function post(body: unknown): Promise<Response> {
  return api.POST!(new Request("http://x/__pinedan/api/tabs", { method: "POST", body: JSON.stringify(body) }));
}

const read = (path: string) => Bun.file(join(root, path)).text();

describe("tabs.ts", () => {
  describe("routes", () => {
    it("lists the site's tabs", async () => {
      const tabs = await (await api.GET!(new Request("http://x/__pinedan/api/tabs"))).json();
      expect(tabs.pages).toHaveLength(5);
      expect(tabs.tabs[0]).toEqual({ href: "index.html", label: "installation" });
    });

    it("writes every changed page and creates the new one", async () => {
      const response = await post({ op: "add", label: "shop", href: "shop.html", template: "<body>\n</body>" });
      expect((await response.json()).changed.sort()).toEqual(["bio--contact.html", "index.html", "other.html", "photo--video.html", "shop.html", "web.html"]);
      expect(await read("index.html")).toContain(`<li><a href="shop.html">shop</a></li>`);
      expect(await read("shop.html")).toContain(`<li class="active"><a href="shop.html">shop</a></li>`);
    });

    it("moves a renamed page", async () => {
      const result = await (await post({ op: "renamePage", from: "web.html", to: "websites.html" })).json();
      expect(result.deleted).toEqual(["web.html"]);
      expect(await Bun.file(join(root, "web.html")).exists()).toBe(false);
      expect(await read("websites.html")).toContain(`<li class="active"><a href="websites.html">web</a></li>`);
    });

    it("deletes a removed tab's page and reports inbound links", async () => {
      const result = await (await post({ op: "remove", href: "benslop/about.html", deleteFile: true })).json();
      expect(result).toEqual({ error: "no tab: benslop/about.html" });
      const removed = await (await post({ op: "remove", href: "web.html", deleteFile: true })).json();
      expect(removed).toEqual({ changed: ["index.html", "bio--contact.html", "photo--video.html", "other.html"].sort(), deleted: ["web.html"], inbound: [] });
      expect(await Bun.file(join(root, "web.html")).exists()).toBe(false);
    });

    it("creates a page that is not a tab", async () => {
      const result = await (await post({ op: "page", path: "benslop/work/new.html", template: await read("web.html"), base: "web.html" })).json();
      expect(result).toEqual({ changed: ["benslop/work/new.html"], deleted: [], inbound: [] });
      expect(await read("benslop/work/new.html")).toContain(`<a href="../../web.html">web</a>`);
      expect(await read("index.html")).not.toContain("new.html");
    });

    it("deletes a page that is not a tab", async () => {
      const result = await (await post({ op: "deletePage", path: "benslop/about.html" })).json();
      expect(result.deleted).toEqual(["benslop/about.html"]);
      expect(await Bun.file(join(root, "benslop/about.html")).exists()).toBe(false);
    });

    it("reports what would change on a dry run without writing", async () => {
      const result = await (await post({ op: "remove", href: "web.html", deleteFile: true, dryRun: true })).json();
      expect(result.deleted).toEqual(["web.html"]);
      expect(await Bun.file(join(root, "web.html")).exists()).toBe(true);
      expect(await read("index.html")).toContain("web.html");
    });

    it("refuses bad ops with a 409", async () => {
      expect((await post({ op: "nope" })).status).toBe(409);
      expect((await post({ op: "reorder", hrefs: [] })).status).toBe(409);
    });

    it("rethrows unexpected errors", async () => {
      await expect(api.POST!(new Request("http://x/__pinedan/api/tabs", { method: "POST", body: "not json" }))).rejects.toThrow();
    });
  });

  describe("applyTabsOp", () => {
    it("dispatches every op", async () => {
      const files = { "a.html": `<nav data-block="tabs"><a href="a.html" aria-current="page">a</a></nav>` };
      const ops: TabsOp[] = [
        { op: "rename", href: "a.html", label: "b" },
        { op: "reorder", hrefs: ["a.html"] },
        { op: "sync" },
        { op: "remove", href: "a.html" },
        { op: "page", path: "b.html", template: "<p>b</p>" },
      ];
      expect(ops.map((op) => Object.keys(applyTabsOp(files, op).files))).toEqual([["a.html"], [], [], ["a.html"], ["b.html"]]);
      expect(applyTabsOp({ ...files, "c.html": "" }, { op: "deletePage", path: "c.html" }).deleted).toEqual(["c.html"]);
    });
  });
});
