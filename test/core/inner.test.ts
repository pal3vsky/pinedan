import { describe, expect, it } from "bun:test";
import { innerOf, innerRange, mergeInner, replaceInner, spliceTokens, tokenize, topBlocks } from "../../src/core/inner.ts";
import { SourceError, locatedElements } from "../../src/core/source.ts";

const fixtures = `${import.meta.dir}/fixtures`;
const index = await Bun.file(`${fixtures}/index.html`).text();
const other = await Bun.file(`${fixtures}/other.html`).text();
const variants = await Bun.file(`${fixtures}/variants.html`).text();

function textColumns(html: string): number[] {
  return locatedElements(html).flatMap((element, id) =>
    element.tagName === "div" && element.attrs.some((attr) => attr.name === "class" && attr.value === "col text") ? [id] : [],
  );
}

function idOf(html: string, tagName: string): number {
  return locatedElements(html).findIndex((element) => element.tagName === tagName);
}

function compact(inner: string): string {
  return inner.replace(/>\s+</g, "><").trim();
}

function diffLines(before: string, after: string): { removed: string[]; added: string[] } {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { removed: a.slice(head, a.length - tail), added: b.slice(head, b.length - tail) };
}

describe("inner.ts", () => {
  describe("tokenize", () => {
    it("gives equivalent markup the same keys", () => {
      const keys = (html: string) => tokenize(html).map((token) => token.key);
      expect(keys(`<br/><A HREF='x&amp;y' class=c>&#8217;\n</a>`)).toEqual(keys(`<br><a class="c" href="x&amp;y">’ </a>`));
      expect(keys(`<p style="text-align: center;">`)).toEqual(keys(`<p style="text-align:center">`));
    });

    it("keeps comments and lone angle brackets as their own tokens", () => {
      expect(tokenize("<!-- a -->< b").map((token) => token.key)).toEqual(["<!-- a -->", "<", " ", "b"]);
    });
  });

  describe("topBlocks", () => {
    it("finds each top-level block and skips whitespace and comments between them", () => {
      const html = "\n<p>a<br>b</p>\n<!-- x -->\n<ul><li><p>c</p></li></ul>\n";
      expect(topBlocks(html)!.map((range) => html.slice(range.start, range.end))).toEqual(["<p>a<br>b</p>", "<ul><li><p>c</p></li></ul>"]);
    });

    it("returns null for inline content at the top level", () => {
      expect(topBlocks("<strong>a</strong><br>b")).toBeNull();
      expect(topBlocks("<p>a</p>b")).toBeNull();
    });

    it("returns null for unclosed blocks", () => {
      expect(topBlocks("<p>a")).toBeNull();
    });
  });

  describe("spliceTokens", () => {
    it("keeps the source spelling of every unchanged token", () => {
      expect(spliceTokens(`<em>quoted &#8217;n&nbsp;x</em><br/>`, `<em>quoted ’n&nbsp;y</em><br>`)).toBe(`<em>quoted &#8217;n&nbsp;y</em><br/>`);
    });

    it("handles pure insertion and deletion at the ends", () => {
      expect(spliceTokens("ab", "abc")).toBe("abc");
      expect(spliceTokens("abc", "ab")).toBe("ab");
      expect(spliceTokens("bc", "abc")).toBe("abc");
      expect(spliceTokens("", "")).toBe("");
    });
  });

  describe("mergeInner", () => {
    const source = "\n<p>one</p>\n<p>two words</p>\n<p>three</p>\n";
    const base = "<p>one</p><p>two words</p><p>three</p>";

    it("returns the source untouched when nothing changed", () => {
      expect(mergeInner(source, base, base)).toBe(source);
    });

    it("changes only the edited characters of the edited paragraph", () => {
      expect(mergeInner(source, base, "<p>one</p><p>two great words</p><p>three</p>")).toBe("\n<p>one</p>\n<p>two great words</p>\n<p>three</p>\n");
    });

    it("inserts new paragraphs with the source's separator", () => {
      expect(mergeInner(source, base, "<p>one</p><p>two words</p><p>new</p><p>three</p>")).toBe("\n<p>one</p>\n<p>two words</p>\n<p>new</p>\n<p>three</p>\n");
      expect(mergeInner(source, base, "<p>zero</p><p>one</p><p>two words</p><p>three</p>")).toBe("\n<p>zero</p>\n<p>one</p>\n<p>two words</p>\n<p>three</p>\n");
    });

    it("removes paragraphs together with one separator", () => {
      expect(mergeInner(source, base, "<p>one</p><p>three</p>")).toBe("\n<p>one</p>\n<p>three</p>\n");
      expect(mergeInner(source, base, "<p>two words</p><p>three</p>")).toBe("\n<p>two words</p>\n<p>three</p>\n");
      expect(mergeInner(source, base, "")).toBe("\n\n");
    });

    it("uses a newline separator for a single block on its own line", () => {
      expect(mergeInner("\n<p>a</p>\n", "<p>a</p>", "<p>a</p><p>b</p>")).toBe("\n<p>a</p>\n<p>b</p>\n");
      expect(mergeInner("<p>a</p>", "<p>a</p>", "<p>a</p><p>b</p>")).toBe("<p>a</p><p>b</p>");
    });

    it("never touches an unedited paragraph whose source spelling differs from the editor's", () => {
      const inner = innerOf(variants, textColumns(variants)[0]!);
      const tiptapBase =
        `<p><strong><u>Hand written</u> [2019]</strong><br><em>quoted ’n&nbsp;spaced</em></p>` +
        `<p>A link to <a href="https://example.com/a?x=1&amp;y=2">example</a>, then a wrapped line.</p>` +
        `<p>Last paragraph with a word to change.</p>`;
      const next = tiptapBase.replace("a word to change", "a word changed");
      const merged = mergeInner(inner, tiptapBase, next);
      expect(merged).toBe(inner.replace("a word to change", "a word changed"));
      expect(diffLines(inner, merged)).toEqual({
        removed: ["  <p>Last paragraph with a word to change.</p>"],
        added: ["  <p>Last paragraph with a word changed.</p>"],
      });
    });

    it("keeps the source spelling around an edit inside a differently spelled paragraph", () => {
      const inner = innerOf(variants, textColumns(variants)[0]!);
      const tiptapBase =
        `<p><strong><u>Hand written</u> [2019]</strong><br><em>quoted ’n&nbsp;spaced</em></p>` +
        `<p>A link to <a href="https://example.com/a?x=1&amp;y=2">example</a>, then a wrapped line.</p>` +
        `<p>Last paragraph with a word to change.</p>`;
      const merged = mergeInner(inner, tiptapBase, tiptapBase.replace("Hand written", "Handwritten"));
      expect(merged).toBe(inner.replace("Hand written", "Handwritten"));
    });

    it("falls back to a token splice for inline content", () => {
      const inner = `<strong><u>sound house</u> [2024]</strong><br/>x`;
      expect(mergeInner(inner, `<strong><u>sound house</u> [2024]</strong><br>x`, `<strong><u>sound house</u> [2025]</strong><br>x`)).toBe(
        `<strong><u>sound house</u> [2025]</strong><br/>x`,
      );
    });

    it("falls back to a token splice when the block counts disagree", () => {
      expect(mergeInner("<p>a</p>\n<p>b</p>", "<p>a</p>", "<p>c</p>")).toBe("<p>c</p>");
    });
  });

  describe("innerRange", () => {
    it("spans from the end of the start tag to the start of the end tag", () => {
      const html = `<div class="x"><p>a</p></div>`;
      const range = innerRange(html, idOf(html, "div"));
      expect(html.slice(range.start, range.end)).toBe("<p>a</p>");
    });

    it("refuses unknown ids and elements without an end tag", () => {
      expect(() => innerRange("<p>a</p>", 99)).toThrow("no element 99");
      expect(() => innerRange("<p>a<br>b</p>", idOf("<p>a<br>b</p>", "br"))).toThrow(SourceError);
    });
  });

  describe("replaceInner", () => {
    it("makes a one-word edit a one-line diff on every real text column", () => {
      let edited = 0;
      for (const html of [index, other]) {
        for (const id of textColumns(html)) {
          const inner = innerOf(html, id);
          const base = compact(inner);
          const match = base.match(/<p>([A-Za-z]+) /);
          if (!match) continue;
          const next = base.replace(`<p>${match[1]} `, `<p>${match[1]}X `);
          const after = replaceInner(html, id, next, base);
          const { removed, added } = diffLines(html, after);
          expect(removed.length).toBe(1);
          expect(added).toEqual([removed[0]!.replace(`<p>${match[1]} `, `<p>${match[1]}X `)]);
          edited++;
        }
      }
      expect(edited).toBeGreaterThan(10);
    });

    it("bolds one word inside the strong and underline title", () => {
      const id = textColumns(index)[0]!;
      const base = compact(innerOf(index, id));
      const next = base.replace("1 tree</em>", "1 </em><strong><em>tree</em></strong>");
      const after = replaceInner(index, id, next, base);
      expect(after).toBe(index.replace("1 tree</em>", "1 </em><strong><em>tree</em></strong>"));
      expect(diffLines(index, after).added.length).toBe(1);
    });

    it("leaves the file identical when nothing changed", () => {
      for (const id of textColumns(index)) expect(replaceInner(index, id, compact(innerOf(index, id)), compact(innerOf(index, id)))).toBe(index);
    });

    it("uses the current source as the base when none is given", () => {
      const html = "<div><p>a</p></div>";
      expect(replaceInner(html, idOf(html, "div"), "<p>b</p>")).toBe("<div><p>b</p></div>");
    });
  });
});
