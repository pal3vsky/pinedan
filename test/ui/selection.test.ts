import { beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { ancestry, crumbLabel, parentBlock, select, selectParent, selected } from "../../src/ui/selection.ts";

const window = new Window();
const document = window.document as unknown as Document;
document.body.innerHTML = `<main><section data-block="band"><div data-inner><div data-block="text"><p id="p">Hi</p></div></div></section></main>`;
const p = document.getElementById("p")!;
const text = p.parentElement!;

beforeEach(() => select(null));

describe("selection.ts", () => {
  describe("select", () => {
    it("marks the element and publishes it", () => {
      select(p);
      expect(selected.value).toBe(p);
      expect(p.hasAttribute("data-pd-selected")).toBe(true);
    });

    it("moves the mark to the next element", () => {
      select(p);
      select(text);
      expect(p.hasAttribute("data-pd-selected")).toBe(false);
      expect(text.hasAttribute("data-pd-selected")).toBe(true);
    });

    it("clears the mark when deselecting", () => {
      select(p);
      select(null);
      expect(selected.value).toBeNull();
      expect(p.hasAttribute("data-pd-selected")).toBe(false);
    });

    it("ignores reselecting the same element", () => {
      select(p);
      const before = selected.value;
      select(p);
      expect(selected.value).toBe(before);
    });
  });

  describe("parentBlock", () => {
    it("returns the parent element", () => {
      expect(parentBlock(p)).toBe(text);
    });

    it("stops at body", () => {
      expect(parentBlock(document.body)).toBeNull();
    });
  });

  describe("selectParent", () => {
    it("selects the parent", () => {
      select(p);
      selectParent();
      expect(selected.value).toBe(text);
    });

    it("deselects from body", () => {
      select(document.body);
      selectParent();
      expect(selected.value).toBeNull();
    });

    it("does nothing without a selection", () => {
      selectParent();
      expect(selected.value).toBeNull();
    });
  });

  describe("crumbLabel", () => {
    it("prefers the data-block name", () => {
      expect(crumbLabel(text)).toBe("text");
    });

    it("falls back to the lowercase tag name", () => {
      expect(crumbLabel(p)).toBe("p");
    });
  });

  describe("ancestry", () => {
    it("lists body down to the element", () => {
      expect(ancestry(p).map(crumbLabel)).toEqual(["body", "main", "band", "div", "text", "p"]);
    });
  });
});
