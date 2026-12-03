import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { SourceError, hashSource, locatedElements } from "../../src/core/source.ts";
import { applyInner, routes } from "../../src/routes/richtext.ts";

const page = `<!doctype html>\n<html>\n<body>\n<div class="col text">\n<p>one</p>\n<p>two</p>\n</div>\n</body>\n</html>\n`;
const column = locatedElements(page).findIndex((element) => element.tagName === "div");

let root: string;
let site: Site;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-"));
  await Bun.write(join(root, "index.html"), page);
  site = new Site(root);
});

function post(body: unknown): Promise<Response> {
  return routes(site)["/__pinedan/api/inner"]!.POST!(new Request("http://x/__pinedan/api/inner", { method: "POST", body: JSON.stringify(body) }));
}

describe("richtext.ts", () => {
  describe("applyInner", () => {
    it("writes only the changed paragraph and returns the new hash", async () => {
      const result = await applyInner(site, { file: "index.html", hash: hashSource(page), id: column, inner: "<p>one</p><p>two!</p>", base: "<p>one</p><p>two</p>" });
      const after = await site.read("index.html");
      expect(after).toBe(page.replace("<p>two</p>", "<p>two!</p>"));
      expect(result).toEqual({ file: "index.html", hash: hashSource(after), reload: false });
    });

    it("asks for a reload when the number of elements changed", async () => {
      const result = await applyInner(site, { file: "index.html", hash: hashSource(page), id: column, inner: "<p>one</p><p>two</p><p>three</p>", base: "<p>one</p><p>two</p>" });
      expect(result.reload).toBe(true);
      expect(await site.read("index.html")).toBe(page.replace("<p>two</p>\n", "<p>two</p>\n<p>three</p>\n"));
    });

    it("leaves the file alone when nothing changed", async () => {
      const result = await applyInner(site, { file: "index.html", hash: hashSource(page), id: column, inner: "<p>one</p><p>two</p>", base: "<p>one</p><p>two</p>" });
      expect(result.hash).toBe(hashSource(page));
    });

    it("refuses a stale hash", async () => {
      await expect(applyInner(site, { file: "index.html", hash: "stale", id: column, inner: "" })).rejects.toThrow(SourceError);
    });
  });

  describe("routes", () => {
    it("applies a posted edit", async () => {
      const response = await post({ file: "index.html", hash: hashSource(page), id: column, inner: "<p>uno</p><p>two</p>", base: "<p>one</p><p>two</p>" });
      expect(response.status).toBe(200);
      expect(await site.read("index.html")).toBe(page.replace("one", "uno"));
    });

    it("answers 409 for source errors", async () => {
      const response = await post({ file: "index.html", hash: "stale", id: column, inner: "" });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "file changed on disk, reload the page" });
    });

    it("rethrows anything else", async () => {
      await expect(post({ file: "index.html", hash: hashSource(page), id: column, inner: "<p>x</p>", base: 5 })).rejects.toThrow();
    });
  });
});
