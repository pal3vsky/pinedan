import { describe, expect, it } from "bun:test";
import { blockPath, blockTree, blockType, blocks, validateInsert, type BlockNode } from "../../src/core/blocks.ts";
import { locatedElements } from "../../src/core/source.ts";

const kit = await Bun.file(`${import.meta.dir}/fixtures/blocks.html`).text();
const tree = blockTree(kit);

function outline(nodes: BlockNode[]): unknown[] {
  return nodes.flatMap((node) => {
    const children = outline(node.children);
    if (node.type === "raw" && !children.length) return [];
    return [children.length ? { [node.type]: children } : node.type];
  });
}

function find(type: string, nth = 0): number {
  const found: number[] = [];
  const visit = (nodes: BlockNode[]) => nodes.forEach((node) => (node.type === type && found.push(node.id), visit(node.children)));
  visit(tree);
  return found[nth]!;
}

function gridWith(cells: number): BlockNode[] {
  return blockTree(`<div data-inner><div data-block="grid">${`<div data-block="cell"></div>`.repeat(cells)}</div></div>`);
}

describe("blocks.ts", () => {
  describe("blocks", () => {
    it("describes every block in the vocabulary with a label and a lucide icon", () => {
      expect(Object.keys(blocks)).toEqual(["band", "inner", "text", "image", "embed", "grid", "gallery", "cell", "tabs", "spacer", "divider", "raw"]);
      for (const [type, block] of Object.entries(blocks)) {
        expect(block.type).toBe(type as never);
        expect(block.label).toBeTruthy();
        expect(block.icon).toMatch(/^[a-z][a-z0-9-]*$/);
      }
    });

    it("lets flows hold content, grids hold cells and cells hold no grids", () => {
      expect(blocks.inner.canContain("grid")).toBe(true);
      expect(blocks.inner.canContain("tabs")).toBe(true);
      expect(blocks.grid.allowedChildren).toEqual(["cell"]);
      expect(blocks.cell.canContain("grid")).toBe(false);
      expect(blocks.cell.canContain("text")).toBe(true);
      expect(blocks.raw.canContain("grid")).toBe(false);
      expect(blocks.raw.canContain("cell")).toBe(false);
      expect(blocks.band.canContain("inner")).toBe(true);
      expect(blocks.text.canContain("raw")).toBe(true);
      expect(blocks.divider.canContain("raw")).toBe(false);
    });

    it("lets galleries go in flows and cells and hold only images", () => {
      expect(blocks.gallery.label).toBe("Gallery");
      expect(blocks.gallery.icon).toBe("images");
      expect(blocks.inner.canContain("gallery")).toBe(true);
      expect(blocks.cell.canContain("gallery")).toBe(true);
      expect(blocks.raw.canContain("gallery")).toBe(false);
      expect(blocks.gallery.allowedChildren).toEqual(["image"]);
    });
  });

  describe("blockType", () => {
    it("matches data-block, data-inner and falls back to raw", () => {
      const [band, inner, text, plain] = locatedElements(`<section data-block="band"><div data-inner><div data-block="text"><p>x</p></div></div></section>`);
      expect([band, inner, text, plain].map((element) => blockType(element!))).toEqual(["band", "inner", "text", "raw"]);
    });
  });

  describe("blockTree", () => {
    it("reads the kit page as bands, flows, grids and cells", () => {
      expect(outline(tree)).toEqual([
        {
          raw: [
            {
              raw: [
                { band: [{ inner: ["text", "tabs"] }] },
                { raw: [{ band: [{ inner: ["text", { grid: [{ cell: ["image"] }, { cell: ["embed"] }, { cell: ["embed"] }] }, "spacer", "divider"] }] }] },
                { band: [{ inner: ["text"] }] },
              ],
            },
          ],
        },
      ]);
    });

    it("uses source ids, tags and ranges", () => {
      const header = blockPath(tree, find("band"))!.at(-1)!;
      expect(header.tag).toBe("header");
      expect(header.id).toBe(locatedElements(kit).findIndex((element) => element.tagName === "header"));
      expect(kit.slice(header.range.start, header.range.end)).toStartWith(`<header data-block="band"`);
      expect(kit.slice(header.range.start, header.range.end)).toEndWith(`</header>`);
    });

    it("hoists children of implicit elements to the nearest located ancestor", () => {
      const [table] = blockTree(`<table><tr><td>x</td></tr></table>`);
      expect(table!.tag).toBe("table");
      expect(table!.children.map((child) => child.tag)).toEqual(["tr"]);
    });

    it("returns several roots for a fragment", () => {
      expect(blockTree(`<p>a</p><p>b</p>`).map((node) => node.id)).toEqual([0, 1]);
    });
  });

  describe("blockPath", () => {
    it("returns the ancestors of a node down to the node", () => {
      expect(blockPath(tree, find("cell"))!.map((node) => node.type).slice(-4)).toEqual(["band", "inner", "grid", "cell"]);
      expect(blockPath(tree, 999)).toBeNull();
    });
  });

  describe("validateInsert", () => {
    it("accepts content in flows and cells", () => {
      expect(validateInsert(tree, find("inner", 1), "append", "grid")).toBeNull();
      expect(validateInsert(tree, find("text", 1), "after", "image")).toBeNull();
      expect(validateInsert(tree, find("image"), "before", "text")).toBeNull();
      expect(validateInsert(tree, find("grid"), "append", "cell")).toBeNull();
    });

    it("keeps grids out of cells and raw html", () => {
      expect(validateInsert(tree, find("cell"), "append", "grid")).toBe("Grid cannot go inside Cell");
      expect(validateInsert(tree, find("image"), "after", "grid")).toBe("Grid cannot go inside Cell");
      const legacy = blockTree(`<main><p>x</p></main>`);
      expect(validateInsert(legacy, 0, "append", "grid")).toBe("Grid cannot go inside HTML");
    });

    it("keeps cells inside grids", () => {
      expect(validateInsert(tree, find("text", 1), "after", "cell")).toBe("Cell cannot go inside Inner");
      expect(validateInsert(tree, find("cell"), "after", "cell")).toBeNull();
    });

    it("caps a grid at nine cells unless the cell is already in it", () => {
      const full = gridWith(9);
      expect(validateInsert(gridWith(8), 1, "append", "cell")).toBeNull();
      expect(validateInsert(full, 1, "append", "cell")).toBe("a grid holds at most 9 cells");
      expect(validateInsert(full, 2, "after", "cell", 5)).toBeNull();
    });

    it("allows one inner wrapper per band", () => {
      expect(validateInsert(tree, find("band"), "append", "inner")).toBe("a band has exactly one inner wrapper");
      expect(validateInsert(tree, find("band"), "append", "inner", find("inner"))).toBeNull();
    });

    it("keeps tabs in the header", () => {
      expect(validateInsert(tree, find("inner"), "append", "tabs")).toBeNull();
      expect(validateInsert(tree, find("inner", 1), "append", "tabs")).toBe("tabs only go in the header");
    });

    it("puts galleries in flows and cells with only images inside", () => {
      const html = `<div data-inner><div data-block="gallery" data-cols="3"><figure data-block="image"><img src="a" alt=""></figure></div><div data-block="grid"><div data-block="cell"></div></div></div>`;
      const page = blockTree(html);
      expect(validateInsert(page, 0, "append", "gallery")).toBeNull();
      expect(validateInsert(page, 5, "append", "gallery")).toBeNull();
      expect(validateInsert(page, 1, "append", "image")).toBeNull();
      expect(validateInsert(page, 2, "after", "image")).toBeNull();
      expect(validateInsert(page, 1, "append", "text")).toBe("Text cannot go inside Gallery");
      expect(validateInsert(page, 2, "after", "embed")).toBe("Embed cannot go inside Gallery");
      expect(validateInsert(page, 1, "append", "gallery")).toBe("Gallery cannot go inside Gallery");
      expect(validateInsert(page, 1, "append", "raw")).toBe("HTML cannot go inside Gallery");
      expect(validateInsert(page, 4, "append", "gallery")).toBe("Gallery cannot go inside Grid");
    });

    it("refuses unknown targets and siblings of the root", () => {
      expect(validateInsert(tree, 999, "after", "text")).toBe("no element 999");
      expect(validateInsert(tree, 0, "before", "text")).toBe("cannot insert outside the page");
    });
  });
});
