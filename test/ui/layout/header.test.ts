import { describe, expect, it } from "bun:test";
import { headerHeight, maxHeader, minHeader } from "../../../src/ui/layout/header.ts";

describe("header.ts", () => {
  describe("headerHeight", () => {
    it("adds the pointer travel to the start height", () => {
      expect(headerHeight(120, 30, 1)).toBe(150);
    });

    it("undoes the preview scale", () => {
      expect(headerHeight(120, 30, 0.5)).toBe(180);
      expect(headerHeight(120, 30, 0)).toBe(150);
    });

    it("clamps to a sensible range", () => {
      expect(headerHeight(120, -500, 1)).toBe(minHeader);
      expect(headerHeight(120, 5000, 1)).toBe(maxHeader);
    });

    it("rounds to whole pixels", () => {
      expect(headerHeight(100.4, 0.3, 1)).toBe(101);
    });
  });
});
