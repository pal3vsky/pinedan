import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { describeControl, describeTarget } from "../../src/ui/hint.ts";

const document = new Window().document as unknown as Document;
document.body.innerHTML = `
<main data-pd="2">
  <p data-pd="3">Hello <strong data-pd="4">there</strong></p>
  <div data-pd="5" data-block="grid"><span>x</span></div>
  <div data-pd="6" class="box"><img data-pd="7"></div>
</main>
<button data-help="Undo: take it back" title="Undo">u</button>
<button title="Only a title"><svg></svg></button>
<button aria-label="Only a label"></button>
<div><span>nothing</span></div>`;

describe("hint.ts", () => {
  describe("describeTarget", () => {
    it("says text is editable when hovering text", () => {
      expect(describeTarget(document.querySelector("strong")!)).toContain("click to edit the text");
    });

    it("uses the block type when there is one", () => {
      expect(describeTarget(document.querySelector("span")!)).toContain("click to select the grid");
    });

    it("falls back to plain selection", () => {
      expect(describeTarget(document.querySelector("img")!)).toContain("click to select");
    });

    it("is empty outside located elements", () => {
      expect(describeTarget(document.body)).toBe("");
    });
  });

  describe("describeControl", () => {
    it("prefers data-help, then title, then aria-label", () => {
      const [help, title, label] = document.querySelectorAll("button");
      expect(describeControl(help!)).toBe("Undo: take it back");
      expect(describeControl(title!.querySelector("svg")!)).toBe("Only a title");
      expect(describeControl(label!)).toBe("Only a label");
    });

    it("is empty when nothing describes the element", () => {
      expect(describeControl(document.querySelector("div > span:last-child")!)).toBe("");
    });
  });
});
