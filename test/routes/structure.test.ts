import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { hashSource, locatedElements } from "../../src/core/source.ts";
import { applyOp, routes, type StructureOp } from "../../src/routes/structure.ts";
import { blockPath, blockTree } from "../../src/core/blocks.ts";
import { editAttribute } from "../../src/core/source.ts";

const kit = await Bun.file(`${import.meta.dir}/../core/fixtures/blocks.html`).text();
const classic = await Bun.file(`${import.meta.dir}/../core/fixtures/adopt/classic-index.html`).text();
const benslop = await Bun.file(`${import.meta.dir}/../core/fixtures/adopt/work-pax.html`).text();

function idWith(html: string, value: string, nth = 0): number {
  const elements = locatedElements(html);
  const matches = elements.filter((element) => element.attrs.some((attr) => attr.value === value));
  return elements.indexOf(matches[nth]!);
}

const grid = idWith(kit, "grid");
const cell = idWith(kit, "cell");
const image = idWith(kit, "image");
const text = idWith(kit, "text", 1);
const flow = idWith(kit, "", 1);
const header = idWith(kit, "header");

let root: string;
let site: Site;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-"));
  await Bun.write(join(root, "index.html"), kit);
  site = new Site(root);
});

function post(body: unknown): Promise<Response> {
  const handler = routes(site)["/__pinedan/api/structure"]!.POST!;
  return handler(new Request("http://localhost/__pinedan/api/structure", { method: "POST", body: JSON.stringify(body) }));
}

describe("structure.ts", () => {
  describe("applyOp", () => {
    it("removes, duplicates and unwraps", () => {
      expect(applyOp(kit, { kind: "remove", id: image })).not.toContain(`data-block="image"`);
      expect(applyOp(kit, { kind: "duplicate", id: text }).split(`<h2>Title</h2>`).length).toBe(3);
      expect(applyOp(kit, { kind: "unwrap", id: image })).toContain(`      <div data-block="cell">\n        <img src="images/x/a.jpg"`);
    });

    it("inserts a block where the vocabulary allows it", () => {
      expect(applyOp(kit, { kind: "insert", target: grid, position: "append", html: `<div data-block="cell"></div>` })).toContain(
        `      <div data-block="cell"></div>\n    </div>`,
      );
      expect(applyOp(kit, { kind: "insert", target: text, position: "after", html: `plain text` })).toContain(`text.</p></div>\n    plain text\n`);
    });

    it("refuses inserts the vocabulary forbids", () => {
      expect(() => applyOp(kit, { kind: "insert", target: cell, position: "append", html: `<div data-block="grid"></div>` })).toThrow("Grid cannot go inside Cell");
    });

    it("refuses duplicating a cell in a full grid", () => {
      const full = kit.replace(`<div data-block="grid" data-cols="3">`, `<div data-block="grid" data-cols="3">${`<div data-block="cell"></div>`.repeat(6)}`);
      expect(() => applyOp(full, { kind: "duplicate", id: idWith(full, "cell") })).toThrow("a grid holds at most 9 cells");
    });

    it("moves blocks within the rules", () => {
      expect(applyOp(kit, { kind: "move", id: image, target: text, position: "after" })).toContain(`text.</p></div>\n    <figure`);
      expect(applyOp(kit, { kind: "move", id: cell, target: idWith(kit, "cell", 2), position: "after" })).toContain(`example.com</a></div>\n      <div data-block="cell">`);
      expect(() => applyOp(kit, { kind: "move", id: cell, target: text, position: "after" })).toThrow("Cell cannot go inside Inner");
    });

    it("wraps only what the wrapper may hold", () => {
      expect(applyOp(kit, { kind: "wrap", ids: [image], open: `<div class="frame">`, close: `</div>` })).toContain(`<div class="frame">\n          <figure`);
      expect(() => applyOp(kit, { kind: "wrap", ids: [text], open: `<div data-block="text">`, close: `</div>` })).toThrow("Text cannot go inside Text");
      expect(() => applyOp(kit, { kind: "wrap", ids: [text], open: `<div data-block="cell">`, close: `</div>` })).toThrow("Cell cannot go inside Inner");
      expect(() => applyOp(kit, { kind: "wrap", ids: [], open: `<div>`, close: `</div>` })).toThrow("no element -1");
    });

    it("refuses unwrapping a grid into a flow", () => {
      expect(() => applyOp(kit, { kind: "unwrap", id: grid })).toThrow("Cell cannot go inside Inner");
    });

    it("sets a style property", () => {
      expect(applyOp(kit, { kind: "style", id: header, prop: "--band-h", value: "90px" })).toBe(kit.replace("--band-h: 120px", "--band-h: 90px"));
    });

    it("refuses unknown ids and ops", () => {
      expect(() => applyOp(kit, { kind: "duplicate", id: 999 })).toThrow("no element 999");
      expect(() => applyOp(kit, { kind: "nope" } as unknown as StructureOp)).toThrow("unknown structure op");
    });
  });

  describe("routes", () => {
    it("applies an op to the file and returns the new hash", async () => {
      const response = await post({ file: "index.html", hash: hashSource(kit), op: { kind: "remove", id: image } });
      const after = await site.read("index.html");
      expect(after).toBe(applyOp(kit, { kind: "remove", id: image }));
      expect(await response.json()).toEqual({ file: "index.html", hash: hashSource(after) });
    });

    it("records the op so it can be undone", async () => {
      await post({ file: "index.html", hash: hashSource(kit), op: { kind: "remove", id: image } });
      await site.undo();
      expect(await site.read("index.html")).toBe(kit);
    });

    it("leaves the file untouched when the op changes nothing", async () => {
      const response = await post({ file: "index.html", hash: hashSource(kit), op: { kind: "style", id: flow, prop: "--x", value: null } });
      expect(await response.json()).toEqual({ file: "index.html", hash: hashSource(kit) });
    });

    it("answers 409 for stale hashes and forbidden ops", async () => {
      const stale = await post({ file: "index.html", hash: "stale", op: { kind: "remove", id: image } });
      expect(stale.status).toBe(409);
      expect(await stale.json()).toEqual({ error: "file changed on disk, reload the page" });
      const forbidden = await post({ file: "index.html", hash: hashSource(kit), op: { kind: "insert", target: cell, position: "append", html: `<div data-block="grid"></div>` } });
      expect(forbidden.status).toBe(409);
      expect(await site.read("index.html")).toBe(kit);
    });

    it("lets unexpected errors through", async () => {
      await expect(post({ file: "index.html", hash: hashSource(kit) })).rejects.toThrow(TypeError);
    });
  });

  describe("raw elements on legacy pages", () => {
    const tags = locatedElements(classic).map((element) => element.tagName);
    const first = tags.indexOf("section");
    const second = tags.indexOf("section", first + 1);
    const rule = tags.indexOf("hr");
    const paragraph = tags.indexOf("p");
    const video = idWith(classic, "video");

    it("reports legacy markup as raw", () => {
      for (const id of [first, rule, paragraph, video]) expect(blockPath(blockTree(classic), id)!.at(-1)!.type).toBe("raw");
    });

    it("moves a raw section after another", () => {
      const out = applyOp(classic, { kind: "move", id: first, target: second, position: "after" });
      expect(out.indexOf("Treehouse / Treehome")).toBeGreaterThan(out.indexOf("sound house"));
      expect(out.split("\n").length).toBe(classic.split("\n").length);
    });

    it("moves a raw paragraph into another column", () => {
      const out = applyOp(classic, { kind: "move", id: paragraph, target: video, position: "after" });
      expect(out).toContain(`</iframe></div>\n<p><strong><u>Treehouse / Treehome</u>`);
    });

    it("duplicates and deletes raw elements", () => {
      expect(applyOp(classic, { kind: "duplicate", id: video }).split("embed/9gkfZCGkrGg").length).toBe(3);
      const removed = applyOp(classic, { kind: "remove", id: rule });
      expect(removed.split("<hr>").length).toBe(classic.split("<hr>").length - 1);
      expect(classic.split("\n").length - removed.split("\n").length).toBe(1);
    });

    it("aligns raw elements with data-align and style", () => {
      expect(editAttribute(classic, first, "data-align", "center")).toContain(`<section class="row wide" data-align="center">`);
      expect(applyOp(benslop, { kind: "style", id: idWith(benslop, "work"), prop: "text-align", value: "center" })).toContain(`<article class="work" style="text-align: center">`);
    });

    it("applies raw edits through the route and undoes them", async () => {
      await Bun.write(join(root, "index.html"), classic);
      site = new Site(root);
      const response = await post({ file: "index.html", hash: hashSource(classic), op: { kind: "move", id: rule, target: first, position: "before" } });
      expect(response.status).toBe(200);
      expect(await site.read("index.html")).toContain(`<main>\n<hr>\n<section class="row wide">`);
      await site.undo();
      expect(await site.read("index.html")).toBe(classic);
    });
  });
});
