import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { hashSource } from "../../src/core/source.ts";
import { applyLayout, frameBundle, routes } from "../../src/routes/layout.ts";

const html = `<main>\n  <div data-block="grid" data-cols="1">\n    <div data-block="cell"></div>\n  </div>\n</main>\n`;

let root: string;
let site: Site;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-layout-"));
  await Bun.write(join(root, "index.html"), html);
  site = new Site(root);
});

function post(body: unknown): Promise<Response> {
  const handler = routes(site)["/__pinedan/api/layout"]!.POST!;
  return handler(new Request("http://localhost/__pinedan/api/layout", { method: "POST", body: JSON.stringify(body) }));
}

describe("layout.ts", () => {
  describe("applyLayout", () => {
    it("applies attribute and structure ops in order", () => {
      const out = applyLayout(html, [
        { kind: "attribute", id: 1, name: "data-cols", value: "2" },
        { kind: "insert", target: 2, position: "after", html: `<div data-block="cell"></div>` },
      ]);
      expect(out).toBe(`<main>\n  <div data-block="grid" data-cols="2">\n    <div data-block="cell"></div>\n    <div data-block="cell"></div>\n  </div>\n</main>\n`);
    });
  });

  describe("frameBundle", () => {
    it("bundles drag and drop for the site iframe once", async () => {
      const code = await frameBundle();
      expect(code).toContain("__pinedanDnd");
      expect(await frameBundle()).toBe(code);
    });
  });

  describe("routes", () => {
    it("applies a batch as one undo step", async () => {
      const response = await post({
        file: "index.html",
        hash: hashSource(html),
        ops: [
          { kind: "attribute", id: 1, name: "data-cols", value: "3" },
          { kind: "insert", target: 2, position: "after", html: `<div data-block="cell"></div>\n<div data-block="cell"></div>` },
        ],
      });
      const after = await Bun.file(join(root, "index.html")).text();
      expect(await response.json()).toEqual({ file: "index.html", hash: hashSource(after) });
      expect(after.match(/data-block="cell"/g)!.length).toBe(3);
      await site.undo();
      expect(await Bun.file(join(root, "index.html")).text()).toBe(html);
    });

    it("rejects a stale hash or a bad op with 409", async () => {
      expect((await post({ file: "index.html", hash: "stale", ops: [] })).status).toBe(409);
      const response = await post({ file: "index.html", hash: hashSource(html), ops: [{ kind: "remove", id: 99 }] });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "no element 99" });
    });

    it("rethrows unexpected errors", async () => {
      await expect(post({ file: "index.html", hash: hashSource(html), ops: [{ kind: "attribute", id: 1, name: "x", value: {} }] })).rejects.toThrow();
    });

    it("serves the iframe script", async () => {
      const response = await routes(site)["/__pinedan/frame.js"]!.GET!(new Request("http://localhost/__pinedan/frame.js"));
      expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
      expect(await response.text()).toContain("__pinedanDnd");
    });
  });
});
