import { describe, expect, it } from "bun:test";
import { applyLayout } from "../../../src/routes/layout.ts";
import { locatedElements } from "../../../src/core/source.ts";
import { emptyCells, gridSize, planResize, sizeLabel, type GridState } from "../../../src/ui/layout/grid.ts";

const cells = (count: number, full: number[] = []) => Array.from({ length: count }, (_, index) => ({ id: 10 + index, empty: !full.includes(index) }));

describe("grid.ts", () => {
  describe("gridSize", () => {
    it("derives rows from the cell count", () => {
      expect(gridSize(3, 6)).toEqual({ cols: 3, rows: 2 });
      expect(gridSize(2, 3)).toEqual({ cols: 2, rows: 2 });
    });

    it("clamps columns and keeps at least one row", () => {
      expect(gridSize(0, 0)).toEqual({ cols: 1, rows: 1 });
      expect(gridSize(5, 9)).toEqual({ cols: 3, rows: 3 });
    });
  });

  describe("sizeLabel", () => {
    it("reads columns by rows", () => {
      expect(sizeLabel({ cols: 2, rows: 3 })).toBe("2 × 3");
    });
  });

  describe("emptyCells", () => {
    it("writes one empty cell per line", () => {
      expect(emptyCells(2)).toBe(`<div data-block="cell"></div>\n<div data-block="cell"></div>`);
    });
  });

  describe("planResize", () => {
    const grid: GridState = { id: 9, cols: 2, cells: cells(4, [0, 1]) };

    it("does nothing for the same size", () => {
      expect(planResize(grid, { cols: 2, rows: 2 })).toEqual({ ops: [] });
    });

    it("changes columns without touching cells when the count holds", () => {
      expect(planResize({ id: 9, cols: 3, cells: cells(6) }, { cols: 2, rows: 3 })).toEqual({
        ops: [{ kind: "attribute", id: 9, name: "data-cols", value: "2" }],
      });
    });

    it("appends empty cells after the last one", () => {
      expect(planResize(grid, { cols: 3, rows: 2 })).toEqual({
        ops: [
          { kind: "attribute", id: 9, name: "data-cols", value: "3" },
          { kind: "insert", target: 13, position: "after", html: emptyCells(2) },
        ],
      });
    });

    it("fills an empty grid", () => {
      expect(planResize({ id: 9, cols: 1, cells: [] }, { cols: 1, rows: 2 })).toEqual({
        ops: [{ kind: "insert", target: 9, position: "append", html: emptyCells(2) }],
      });
    });

    it("removes trailing empty cells from the end first", () => {
      expect(planResize(grid, { cols: 1, rows: 2 })).toEqual({
        ops: [
          { kind: "attribute", id: 9, name: "data-cols", value: "1" },
          { kind: "remove", id: 13 },
          { kind: "remove", id: 12 },
        ],
      });
    });

    it("refuses to delete cells with content", () => {
      expect(planResize(grid, { cols: 1, rows: 1 }).error).toBe("Empty the last cells before making the grid smaller");
    });

    it("refuses sizes outside 1 to 3", () => {
      expect(planResize(grid, { cols: 4, rows: 1 }).error).toBe("grids go up to 3 × 3");
      expect(planResize(grid, { cols: 1, rows: 0 }).error).toBe("grids go up to 3 × 3");
    });

    it("produces ops the server applies in one go", () => {
      const html = `<main>\n  <div data-block="grid" data-cols="2">\n    <div data-block="cell"><p>a</p></div>\n    <div data-block="cell"></div>\n  </div>\n</main>`;
      const elements = locatedElements(html);
      const id = (selector: (attrs: Record<string, string>) => boolean, nth = 0) =>
        elements.indexOf(elements.filter((element) => selector(Object.fromEntries(element.attrs.map((attr) => [attr.name, attr.value]))))[nth]!);
      const state: GridState = { id: id((attrs) => attrs["data-block"] === "grid"), cols: 2, cells: [0, 1].map((nth) => ({ id: id((attrs) => attrs["data-block"] === "cell", nth), empty: nth === 1 })) };
      const grown = applyLayout(html, planResize(state, { cols: 3, rows: 2 }).ops!);
      expect(grown).toContain(`data-cols="3"`);
      expect(grown.match(/data-block="cell"/g)!.length).toBe(6);
      expect(grown).toContain(`    <div data-block="cell"></div>\n    <div data-block="cell"></div>\n  </div>`);
      const shrunk = applyLayout(html, planResize(state, { cols: 1, rows: 1 }).ops!);
      expect(shrunk).toBe(`<main>\n  <div data-block="grid" data-cols="1">\n    <div data-block="cell"><p>a</p></div>\n  </div>\n</main>`);
    });
  });
});
