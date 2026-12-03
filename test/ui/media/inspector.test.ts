import { describe, expect, it } from "bun:test";
import { bumpLayout, inspectorPosition, layoutTick } from "../../../src/ui/media/inspector.tsx";

const frame = { left: 100, top: 50, right: 1100, bottom: 850 };
const size = { width: 300, height: 80 };

describe("inspector.tsx", () => {
  describe("inspectorPosition", () => {
    it("sits under the element", () => {
      expect(inspectorPosition(frame, 1, { left: 20, top: 100, right: 400, bottom: 300 }, size)).toEqual({ left: 120, top: 358 });
    });

    it("scales with the device preview", () => {
      expect(inspectorPosition(frame, 0.5, { left: 200, top: 100, right: 400, bottom: 300 }, size)).toEqual({ left: 200, top: 208 });
    });

    it("flips above when there is no room below", () => {
      expect(inspectorPosition(frame, 1, { left: 0, top: 500, right: 200, bottom: 790 }, size)).toEqual({ left: 108, top: 462 });
    });

    it("pins to the top of the frame for tall elements", () => {
      expect(inspectorPosition(frame, 1, { left: 990, top: -100, right: 1000, bottom: 1000 }, size)).toEqual({ left: 792, top: 58 });
    });

    it("hides when the element is scrolled away", () => {
      expect(inspectorPosition(frame, 1, { left: 0, top: -300, right: 10, bottom: -100 }, size)).toBeNull();
      expect(inspectorPosition(frame, 1, { left: 0, top: 900, right: 10, bottom: 1000 }, size)).toBeNull();
    });
  });

  describe("bumpLayout", () => {
    it("ticks the layout signal", () => {
      const before = layoutTick.value;
      bumpLayout();
      expect(layoutTick.value).toBe(before + 1);
    });
  });
});
