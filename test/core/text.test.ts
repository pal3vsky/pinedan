import { describe, expect, it } from "bun:test";
import { diffText, escapeAttribute, escapeText, splitUnits } from "../../src/core/text.ts";

function apply(source: string, next: string): string {
  const patch = diffText(source, next);
  return patch ? source.slice(0, patch.start) + patch.insert + source.slice(patch.end) : source;
}

describe("text.ts", () => {
  describe("splitUnits", () => {
    it("decodes entities as single units", () => {
      expect(splitUnits("a&amp;b&#233;&#x41;").map((unit) => unit.text)).toEqual(["a", "&", "b", "é", "A"]);
    });

    it("keeps surrogate pairs together", () => {
      expect(splitUnits("𝐏x").map((unit) => unit.text)).toEqual(["𝐏", "x"]);
    });
  });

  describe("escapeText", () => {
    it("escapes markup characters and non-breaking spaces", () => {
      expect(escapeText("a<b>& ")).toBe("a&lt;b&gt;&amp;&nbsp;");
    });
  });

  describe("escapeAttribute", () => {
    it("escapes ampersands and double quotes", () => {
      expect(escapeAttribute(`a"&b`)).toBe("a&quot;&amp;b");
    });
  });

  describe("diffText", () => {
    it("returns null when nothing changed", () => {
      expect(diffText("Fish &amp; chips", "Fish & chips")).toBeNull();
    });

    it("replaces only the changed middle", () => {
      expect(diffText("hello world", "hello there world")).toEqual({ start: 6, end: 6, insert: "there " });
    });

    it("keeps untouched entities as written", () => {
      expect(apply("Fish &amp; chips &mdash; now", "Fish & chips — later")).toBe("Fish &amp; chips &mdash; later");
    });

    it("escapes inserted markup", () => {
      expect(apply("a", "a <b>")).toBe("a &lt;b&gt;");
    });

    it("handles deleting everything", () => {
      expect(apply("\n  text\n", "")).toBe("");
    });

    it("handles repeated characters without overlapping", () => {
      expect(apply("aaa", "aa")).toBe("aa");
    });
  });
});
