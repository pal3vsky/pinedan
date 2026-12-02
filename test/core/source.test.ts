import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import {
  SourceError,
  annotate,
  editAttribute,
  editTexts,
  hashSource,
  locatedElements,
  textNodes,
} from "../../src/core/source.ts";

const fixtures = `${import.meta.dir}/fixtures`;
const pax = await Bun.file(`${fixtures}/pax.html`).text();
const index = await Bun.file(`${fixtures}/index.html`).text();

function changedLines(before: string, after: string): number {
  const a = before.split("\n");
  const b = after.split("\n");
  return Math.max(a.length, b.length) - a.filter((line, i) => line === b[i]).length;
}

function idOf(html: string, tagName: string, nth = 0): number {
  const elements = locatedElements(html);
  return elements.indexOf(elements.filter((element) => element.tagName === tagName)[nth]!);
}

describe("source.ts", () => {
  describe("hashSource", () => {
    it("is stable and changes with content", () => {
      expect(hashSource("a")).toBe(hashSource("a"));
      expect(hashSource("a")).not.toBe(hashSource("b"));
    });
  });

  describe("annotate", () => {
    it("tags every element with an id and the html element with the hash", () => {
      const annotated = annotate(pax);
      expect(annotated).toContain(`<html data-pd="0" data-pd-hash="${hashSource(pax)}" lang="en">`);
      expect(annotated.match(/ data-pd="/g)!.length).toBe(locatedElements(pax).length);
    });

    it("produces ids that match the browser's element order", () => {
      const document = new Window().document;
      document.write(annotate(index));
      const ids = [...document.querySelectorAll("[data-pd]")].map((element) => Number(element.getAttribute("data-pd")));
      expect(ids).toEqual(ids.toSorted((a, b) => a - b));
      expect(ids.length).toBe(locatedElements(index).length);
    });
  });

  describe("editTexts", () => {
    it("changes only the edited words in a paragraph with mixed markup", () => {
      const id = idOf(pax, "p", 3);
      const texts = textNodes(locatedElements(pax)[id]!).map((node) => node.value);
      texts[2] = texts[2]!.replace("Bon-Pasteur", "Bon Pasteur");
      const after = editTexts(pax, id, texts);
      expect(after).toBe(pax.replace("-La Chapelle Historique du Bon-Pasteur", "-La Chapelle Historique du Bon Pasteur"));
      expect(changedLines(pax, after)).toBe(1);
    });

    it("leaves the file identical when nothing changed", () => {
      const id = idOf(index, "p", 0);
      const texts = textNodes(locatedElements(index)[id]!).map((node) => node.value);
      expect(editTexts(index, id, texts)).toBe(index);
    });

    it("leaves the file identical for the whitespace parse5 merges around closing body and html tags", () => {
      const id = idOf(pax, "body");
      const texts = textNodes(locatedElements(pax)[id]!).map((node) => node.value);
      expect(editTexts(pax, id, texts)).toBe(pax);
    });

    it("refuses to edit text whose source range spans markup", () => {
      const id = idOf(pax, "body");
      const texts = textNodes(locatedElements(pax)[id]!).map((node) => node.value);
      texts[texts.length - 1] = "x";
      expect(() => editTexts(pax, id, texts)).toThrow("text spans markup");
    });

    it("refuses when the number of text pieces differs", () => {
      expect(() => editTexts(pax, idOf(pax, "h1"), ["a", "b"])).toThrow(SourceError);
    });

    it("refuses unknown ids", () => {
      expect(() => editTexts(pax, 9999, [])).toThrow("no element 9999");
    });
  });

  describe("editAttribute", () => {
    const img = `<p><img src="a.jpg" alt="old" loading="lazy"><br/></p>`;
    const imgId = idOf(img, "img");
    const brId = idOf(img, "br");

    it("replaces an existing attribute in place", () => {
      expect(editAttribute(img, imgId, "alt", `new "one"`)).toBe(`<p><img src="a.jpg" alt="new &quot;one&quot;" loading="lazy"><br/></p>`);
    });

    it("removes an attribute with its leading space", () => {
      expect(editAttribute(img, imgId, "loading", null)).toBe(`<p><img src="a.jpg" alt="old"><br/></p>`);
    });

    it("adds an attribute before the closing bracket", () => {
      expect(editAttribute(img, imgId, "title", "t")).toBe(`<p><img src="a.jpg" alt="old" loading="lazy" title="t"><br/></p>`);
    });

    it("adds an attribute before a self-closing slash", () => {
      expect(editAttribute(img, brId, "class", "x")).toBe(`<p><img src="a.jpg" alt="old" loading="lazy"><br class="x"/></p>`);
    });

    it("does nothing when removing a missing attribute", () => {
      expect(editAttribute(img, imgId, "title", null)).toBe(img);
    });
  });
});
