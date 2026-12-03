import { describe, expect, it } from "bun:test";
import { fuzzyScore } from "../../src/ui/fuzzy.ts";

describe("fuzzy.ts", () => {
  describe("fuzzyScore", () => {
    it("scores an empty query as zero", () => {
      expect(fuzzyScore("  ", "Laptop")).toBe(0);
    });

    it("matches case-insensitively", () => {
      expect(fuzzyScore("LAP", "laptop")).not.toBeNull();
    });

    it("returns null when a character is missing", () => {
      expect(fuzzyScore("xyz", "Laptop")).toBeNull();
    });

    it("ranks a prefix above a later substring", () => {
      expect(fuzzyScore("bio", "bio--contact.html")!).toBeGreaterThan(fuzzyScore("bio", "work/biomorph.html")!);
    });

    it("ranks a word-start substring above a mid-word one", () => {
      expect(fuzzyScore("par", "Select parent")!).toBeGreaterThan(fuzzyScore("par", "Compare")!);
    });

    it("matches initials across words", () => {
      expect(fuzzyScore("sp", "Select parent")!).toBeGreaterThan(fuzzyScore("sp", "textsplorations")!);
    });

    it("treats camelCase humps as word starts", () => {
      expect(fuzzyScore("ss", "selectSibling")!).toBeGreaterThan(fuzzyScore("ss", "sxxs") ?? 0);
    });

    it("rejects scattered matches", () => {
      expect(fuzzyScore("laptop", "benslop/work/scraps.html Page go open")).toBeNull();
    });

    it("requires every token to match", () => {
      expect(fuzzyScore("go bio", "bio--contact.html go open")).not.toBeNull();
      expect(fuzzyScore("go zzz", "bio--contact.html go open")).toBeNull();
    });

    it("rewards consecutive characters", () => {
      expect(fuzzyScore("tgl", "Toggle")).not.toBeNull();
    });
  });
});
