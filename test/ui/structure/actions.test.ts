import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { annotate } from "../../../src/core/source.ts";
import { select } from "../../../src/ui/selection.ts";
import {
  alignBlock,
  duplicateBlock,
  gridOf,
  gridShape,
  insertAt,
  labelOf,
  moveBlock,
  moveTo,
  parentTarget,
  removeBlock,
  resizeGrid,
  setHeaderHeight,
  spaceBand,
  stepGrid,
  target,
} from "../../../src/ui/structure/actions.ts";
import { idOf, pathOf } from "../../../src/ui/structure/model.ts";
import { connect, frameDocument, notice, showNotice } from "../../../src/ui/structure/ops.ts";

const kit = await Bun.file(`${import.meta.dir}/../../core/fixtures/blocks.html`).text();
const realFetch = globalThis.fetch;
let bodies: any[];
let said: [string, boolean][];
let document: Document;

function one(selector: string, nth = 0): HTMLElement {
  return document.querySelectorAll<HTMLElement>(selector)[nth]!;
}

beforeEach(() => {
  bodies = [];
  said = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init!.body)));
    return Response.json({ file: "index.html", hash: "next" });
  }) as typeof fetch;
  connect({ say: (text, error = false) => said.push([text, error]), changed: () => {} });
  const window = new Window({ url: "http://localhost/index.html" });
  Object.defineProperty(window.location, "reload", { value: () => {} });
  window.document.write(annotate(kit));
  document = window.document as unknown as Document;
  frameDocument.value = document;
  showNotice(null);
  select(null);
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function op() {
  const body = bodies.at(-1);
  return body.op ?? body.ops ?? body;
}

describe("actions.ts", () => {
  describe("target", () => {
    it("acts on the block around the selected markup", () => {
      select(one("h2"));
      expect(target.value).toBe(one("section [data-block=text]"));
      select(null);
      expect(target.value).toBeNull();
    });
  });

  describe("labelOf", () => {
    it("calls raw images and lone-image links images", () => {
      const host = document.createElement("div");
      host.innerHTML = `<a href="a.jpg"><img src="a.jpg"></a><a href="x">x <img src="b.jpg"></a>`;
      expect([host.children[0]!, host.querySelector("img")!, host.children[1]!].map(labelOf)).toEqual(["image", "image", "a"]);
    });

    it("names blocks, band roles and raw tags", () => {
      expect([one("header"), one("section"), one("[data-block=grid]"), one("h2")].map(labelOf)).toEqual(["header", "section", "grid", "h2"]);
    });
  });

  describe("insertAt", () => {
    it("inserts the snippet at the slot and selects it", async () => {
      const inner = one("section [data-inner]");
      await insertAt({ parent: inner, index: 1 }, "<hr data-block=\"divider\">", "divider");
      expect(op()).toEqual({ kind: "insert", target: idOf(one("[data-block=grid]")), position: "before", html: `<hr data-block="divider">` });
      expect(said).toEqual([["Added divider", false]]);
    });
  });

  describe("removeBlock", () => {
    it("deletes the selected block and offers undo", async () => {
      const grid = one("[data-block=grid]");
      select(grid);
      await removeBlock();
      expect(op()).toEqual({ kind: "remove", id: idOf(grid) });
      expect(notice.value).toEqual({ text: "Deleted grid", path: pathOf(grid) });
    });

    it("asks for a selection first", async () => {
      await removeBlock();
      expect(said).toEqual([["Select a block first", true]]);
      expect(bodies).toEqual([]);
    });
  });

  describe("duplicateBlock", () => {
    it("duplicates the block", async () => {
      await duplicateBlock(one("[data-block=spacer]"));
      expect(op()).toEqual({ kind: "duplicate", id: idOf(one("[data-block=spacer]")) });
    });

    it("does nothing without a selection", async () => {
      await duplicateBlock();
      expect(bodies).toEqual([]);
    });
  });

  describe("moveBlock", () => {
    it("moves past the next sibling", async () => {
      await moveBlock(1, one("[data-block=grid]"));
      expect(op()).toEqual({ kind: "move", id: idOf(one("[data-block=grid]")), target: idOf(one("[data-block=divider]")), position: "before" });
    });

    it("says when it cannot go further", async () => {
      await moveBlock(-1, one("section [data-block=text]"));
      await moveBlock(1, one("[data-block=divider]"));
      expect(said).toEqual([
        ["Already at the top", false],
        ["Already at the bottom", false],
      ]);
    });

    it("does nothing without a selection", async () => {
      await moveBlock(1);
      expect(bodies).toEqual([]);
    });
  });

  describe("moveTo", () => {
    it("skips moves that change nothing", async () => {
      await moveTo(one("[data-block=grid]"), { parent: one("section [data-inner]"), index: 2 });
      expect(bodies).toEqual([]);
    });
  });

  describe("alignBlock", () => {
    it("aligns a block", async () => {
      await alignBlock("right", one("[data-block=image]"));
      expect(op()).toEqual({ kind: "attribute", id: idOf(one("[data-block=image]")), name: "data-align", value: "right", file: "index.html", hash: expect.any(String) });
    });

    it("refuses full-width blocks", async () => {
      await alignBlock("right", one("[data-block=spacer]"));
      expect(said).toEqual([["spacer always spans the full width", true]]);
    });

    it("does nothing without a selection", async () => {
      await alignBlock("left");
      expect(bodies).toEqual([]);
    });
  });

  describe("spaceBand", () => {
    it("sets spacing on the band around the block", async () => {
      await spaceBand("s", one("[data-block=image]"));
      expect(op()).toMatchObject({ kind: "attribute", id: idOf(one("section")), name: "data-space", value: "s" });
    });

    it("needs a band", async () => {
      await spaceBand("s", null);
      expect(said).toEqual([["Select a section first", true]]);
    });
  });

  describe("gridOf", () => {
    it("finds the grid around a block", () => {
      expect(gridOf(one("[data-block=image]"))).toBe(one("[data-block=grid]"));
      expect(gridOf(null)).toBeNull();
    });
  });

  describe("gridShape", () => {
    it("reads columns and rows", () => {
      expect(gridShape(one("[data-block=grid]"))).toEqual({ cols: 3, rows: 1 });
    });
  });

  describe("resizeGrid", () => {
    it("grows the grid in one batch", async () => {
      await resizeGrid(one("[data-block=grid]"), { cols: 2, rows: 3 });
      expect(op().map((each: { kind: string }) => each.kind)).toEqual(["attribute", "insert"]);
    });

    it("refuses to drop content", async () => {
      await resizeGrid(one("[data-block=grid]"), { cols: 1, rows: 1 });
      expect(said).toEqual([["Empty the last cells before making the grid smaller", true]]);
    });

    it("does nothing for the same size", async () => {
      await resizeGrid(one("[data-block=grid]"), { cols: 3, rows: 1 });
      expect(bodies).toEqual([]);
    });
  });

  describe("stepGrid", () => {
    it("changes one dimension or applies a function", async () => {
      await stepGrid({ rows: 2 }, one("[data-block=cell]"));
      expect(op()).toMatchObject({ kind: "insert" });
      await stepGrid((size) => ({ ...size, rows: size.rows + 1 }), one("[data-block=grid]"));
      expect(op()).toMatchObject({ kind: "insert" });
    });

    it("needs a grid", async () => {
      await stepGrid({ cols: 2 }, one("[data-block=spacer]"));
      expect(said).toEqual([["Select a grid first", true]]);
    });
  });

  describe("setHeaderHeight", () => {
    it("writes or clears --band-h", async () => {
      await setHeaderHeight(one("header"), 200);
      expect(op()).toEqual({ kind: "style", id: idOf(one("header")), prop: "--band-h", value: "200px" });
      await setHeaderHeight(one("header"), null);
      expect(op()).toEqual({ kind: "style", id: idOf(one("header")), prop: "--band-h", value: null });
      expect(said.map(([text]) => text)).toEqual(["Header 200px", "Header height reset"]);
    });
  });

  describe("parentTarget", () => {
    it("climbs to the next block", () => {
      expect(parentTarget(one("[data-block=image]"))).toBe(one("[data-block=cell]"));
      expect(parentTarget(one("section [data-block=text]"))).toBe(one("section"));
      expect(parentTarget(document.documentElement)).toBeNull();
    });
  });
});
