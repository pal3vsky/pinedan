import { describe, expect, it } from "bun:test";
import { filterMedia, placeHint } from "../../../src/ui/media/media.tsx";

const entry = (path: string, pages: string[] = []) => ({ path, bytes: 1, width: 1, height: 1, pages });

describe("media.tsx", () => {
  describe("filterMedia", () => {
    const entries = [entry("images/b/used.jpg", ["index.html"]), entry("images/a/spare.png"), entry("images/a/used.jpg", ["web.html"])];

    it("lists unused images first, then by path", () => {
      expect(filterMedia(entries, "").map((each) => each.path)).toEqual(["images/a/spare.png", "images/a/used.jpg", "images/b/used.jpg"]);
    });

    it("matches every word against the path", () => {
      expect(filterMedia(entries, "/A/ USED").map((each) => each.path)).toEqual(["images/a/used.jpg"]);
    });

    it("treats unused as a filter", () => {
      expect(filterMedia(entries, "unused").map((each) => each.path)).toEqual(["images/a/spare.png"]);
    });
  });

  describe("placeHint", () => {
    it("explains where new things go", () => {
      expect(placeHint({ fallback: true })).toContain("end of the page");
      expect(placeHint({ fallback: false, position: "append" })).toBe("Goes at the end of the selected section.");
      expect(placeHint({ fallback: false, position: "after" })).toBe("Goes right after the selected block.");
    });
  });
});
