import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { alignOp, aligns, canAlign, currentAlign, currentSpacing, spacingOp, spacings } from "../../../src/ui/layout/align.ts";

const document = new Window().document as unknown as Document;
document.body.innerHTML = `
<section data-pd="1" data-block="band" data-space="l"><div data-pd="2" data-inner>
<div data-pd="3" data-block="text" data-align="center"><p data-pd="4" style="text-align: right">x</p></div>
<div data-pd="5" data-block="spacer"></div><hr data-pd="6" data-block="divider">
<div data-pd="7" data-block="embed"><iframe data-pd="8"></iframe></div><a data-pd="9" data-block="embed" data-kind="link" href="#">l</a>
<p data-pd="10" data-align="sideways">raw</p>
</div></section>`;
const at = (id: number) => document.querySelector(`[data-pd="${id}"]`)!;

describe("align.ts", () => {
  describe("aligns", () => {
    it("is left, center, right", () => {
      expect(aligns).toEqual(["left", "center", "right"]);
      expect(spacings.map((each) => each.label)).toEqual(["S", "M", "L"]);
    });
  });

  describe("canAlign", () => {
    it("excludes full-width blocks", () => {
      expect([1, 3, 4, 9].map((id) => canAlign(at(id)))).toEqual([true, true, true, true]);
      expect([2, 5, 6, 7].map((id) => canAlign(at(id)))).toEqual([false, false, false, false]);
    });
  });

  describe("currentAlign", () => {
    it("reads data-align on blocks and text-align on raw markup", () => {
      expect(currentAlign(at(3))).toBe("center");
      expect(currentAlign(at(4))).toBe("right");
      expect(currentAlign(at(1))).toBeNull();
      expect(currentAlign(at(10))).toBeNull();
    });
  });

  describe("alignOp", () => {
    it("sets data-align on blocks", () => {
      expect(alignOp(at(3), "left")).toEqual({ kind: "attribute", id: 3, name: "data-align", value: "left" });
    });

    it("clears the current alignment when chosen again", () => {
      expect(alignOp(at(3), "center")).toEqual({ kind: "attribute", id: 3, name: "data-align", value: null });
      expect(alignOp(at(4), "right")).toEqual({ kind: "style", id: 4, prop: "text-align", value: null });
    });

    it("uses inline text-align for raw markup", () => {
      expect(alignOp(at(4), "center")).toEqual({ kind: "style", id: 4, prop: "text-align", value: "center" });
    });
  });

  describe("currentSpacing", () => {
    it("reads data-space", () => {
      expect(currentSpacing(at(1))).toBe("l");
      expect(currentSpacing(at(3))).toBeNull();
    });
  });

  describe("spacingOp", () => {
    it("toggles data-space", () => {
      expect(spacingOp(at(1), "s")).toEqual({ kind: "attribute", id: 1, name: "data-space", value: "s" });
      expect(spacingOp(at(1), "l")).toEqual({ kind: "attribute", id: 1, name: "data-space", value: null });
    });
  });
});
