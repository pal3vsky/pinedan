import { describe, expect, it } from "bun:test";
import { altFrom, relativeUrl, snippets } from "../../../src/ui/structure/snippets.ts";

describe("snippets.ts", () => {
  describe("relativeUrl", () => {
    it("is relative to the page's folder", () => {
      expect(relativeUrl("index.html", "images/a.jpg")).toBe("images/a.jpg");
      expect(relativeUrl("benslop/work/pax.html", "images/pax/a.jpg")).toBe("../../images/pax/a.jpg");
      expect(relativeUrl("benslop/work/pax.html", "benslop/work/a.jpg")).toBe("a.jpg");
      expect(relativeUrl("benslop/work/pax.html", "/benslop/b.jpg")).toBe("../b.jpg");
    });

    it("keeps absolute URLs", () => {
      expect(relativeUrl("a/b.html", "https://cdn.example.com/x.jpg")).toBe("https://cdn.example.com/x.jpg");
      expect(relativeUrl("a/b.html", "//cdn.example.com/x.jpg")).toBe("//cdn.example.com/x.jpg");
    });
  });

  describe("altFrom", () => {
    it("turns a file name into words", () => {
      expect(altFrom("pax-2022_02.final.jpg")).toBe("pax 2022 02.final");
    });
  });

  describe("snippets", () => {
    it("writes kit markup for each insertable block", () => {
      expect(snippets.text()).toBe(`<div data-block="text"><p>New text</p></div>`);
      expect(snippets.spacer()).toBe(`<div data-block="spacer" style="--size: 48px"></div>`);
      expect(snippets.divider()).toBe(`<hr data-block="divider">`);
      expect(snippets.image("a.jpg", "A")).toBe(`<figure data-block="image"><img src="a.jpg" alt="A" loading="lazy"></figure>`);
      expect(snippets.section()).toBe(`<section data-block="band">\n  <div data-inner>\n    <div data-block="text"><h2>New section</h2></div>\n  </div>\n</section>`);
      const grid = snippets.grid({ cols: 2, rows: 3 });
      expect(grid.startsWith(`<div data-block="grid" data-cols="2">`)).toBe(true);
      expect(grid.match(/data-block="cell"/g)!.length).toBe(6);
    });
  });
});
