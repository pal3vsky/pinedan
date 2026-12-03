import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { anchorOf, popoverStyle } from "../../src/ui/popover.tsx";

const viewport = { width: 1000, height: 800 };
const anchor = { left: 100, right: 130, top: 10, bottom: 40 };

describe("popover.tsx", () => {
  describe("anchorOf", () => {
    it("reads an element's box", () => {
      const element = new Window().document.createElement("button") as unknown as Element;
      expect(anchorOf(element)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
    });

    it("is null without an element", () => {
      expect(anchorOf(null)).toBeNull();
      expect(anchorOf(undefined)).toBeNull();
    });
  });

  describe("popoverStyle", () => {
    it("opens below the anchor, left aligned", () => {
      expect(popoverStyle(anchor, "left", 300, viewport)).toEqual({ left: "100px", top: "46px", width: "300px", maxHeight: "742px" });
    });

    it("right aligns to the anchor's right edge", () => {
      expect(popoverStyle({ ...anchor, left: 900, right: 990 }, "right", 300, viewport).left).toBe("690px");
    });

    it("stays inside the window", () => {
      expect(popoverStyle({ ...anchor, left: 900, right: 990 }, "left", 300, viewport).left).toBe("692px");
      expect(popoverStyle({ ...anchor, right: 50 }, "right", 300, viewport).left).toBe("8px");
    });

    it("keeps a usable height near the bottom", () => {
      expect(popoverStyle({ ...anchor, bottom: 780 }, "left", 300, viewport).maxHeight).toBe("160px");
    });
  });
});
