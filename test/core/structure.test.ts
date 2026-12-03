import { describe, expect, it } from "bun:test";
import type { DefaultTreeAdapterMap } from "parse5";
import { SourceError, locatedElements } from "../../src/core/source.ts";
import {
  duplicateElement,
  insertHtml,
  moveElement,
  removeElement,
  setStyleProperty,
  unwrapElement,
  wrapElements,
} from "../../src/core/structure.ts";

type Element = DefaultTreeAdapterMap["element"];

const fixtures = `${import.meta.dir}/fixtures`;
const pages = Object.fromEntries(
  await Promise.all(
    ["index.html", "pax.html", "bio--contact.html", "photo--video.html", "blocks.html"].map(
      async (name) => [name, await Bun.file(`${fixtures}/${name}`).text()] as const,
    ),
  ),
);
const pax = pages["pax.html"]!;
const index = pages["index.html"]!;
const bio = pages["bio--contact.html"]!;
const kit = pages["blocks.html"]!;

const list = `<ul>\n  <li>a</li>\n  <li>b</li>\n  <li>c</li>\n</ul>\n`;
const nested = `<div>\n  <section>\n    <p>x</p>\n  </section>\n  <aside>\n    <div>\n      <p>y</p>\n    </div>\n  </aside>\n</div>\n`;

function idOf(html: string, tagName: string, nth = 0): number {
  const elements = locatedElements(html);
  return elements.indexOf(elements.filter((element) => element.tagName === tagName)[nth]!);
}

function idWith(html: string, name: string, value: string, nth = 0): number {
  const elements = locatedElements(html);
  const matches = elements.filter((element) => element.attrs.some((attr) => attr.name === name && attr.value === value));
  return elements.indexOf(matches[nth]!);
}

function changedLines(before: string, after: string): number {
  const a = before.split("\n");
  const b = after.split("\n");
  let row = new Array<number>(b.length + 1).fill(0);
  for (const line of a) {
    const next = [0];
    b.forEach((other, j) => next.push(line === other ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!)));
    row = next;
  }
  return a.length + b.length - 2 * row[b.length]!;
}

function inside(element: Element, ancestor: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentNode && "tagName" in node.parentNode ? node.parentNode : null) {
    if (node === ancestor) return true;
  }
  return false;
}

function wholeLine(html: string, element: Element): boolean {
  const { startOffset, endOffset } = element.sourceCodeLocation!;
  const before = html.slice(html.lastIndexOf("\n", startOffset - 1) + 1, startOffset);
  const after = html.slice(endOffset).split("\n")[0]!;
  return before.trim() === "" && after.trim() === "";
}

function signature(element: Element): string {
  const own = element.childNodes.map((node) => (node.nodeName === "#text" && "value" in node ? node.value : "")).join("");
  return `${element.tagName}:${own.replace(/\s+/g, " ").trim()}`;
}

describe("structure.ts", () => {
  describe("removeElement", () => {
    it("removes a whole line with its indentation and newline", () => {
      expect(removeElement(list, 2)).toBe(`<ul>\n  <li>a</li>\n  <li>c</li>\n</ul>\n`);
    });

    it("removes only the range of an element that shares its line", () => {
      expect(removeElement(`<p>a <b>x</b> c</p>`, 1)).toBe(`<p>a  c</p>`);
    });

    it("removes every line of a multi-line element", () => {
      expect(removeElement(nested, 1)).toBe(`<div>\n  <aside>\n    <div>\n      <p>y</p>\n    </div>\n  </aside>\n</div>\n`);
    });

    it("removes a last line that has no trailing newline", () => {
      expect(removeElement(`<p>a</p>\n<p>b</p>`, 1)).toBe(`<p>a</p>\n`);
    });

    it("removes a nav item from a real page and changes one line", () => {
      const after = removeElement(index, idOf(index, "li", 2));
      expect(after).toBe(index.replace(`    <li><a href="web.html">web</a></li>\n`, ""));
      expect(changedLines(index, after)).toBe(1);
    });

    it("removes a multi-line block from a real page", () => {
      const media = idWith(pax, "class", "media");
      const start = pax.indexOf(`<div class="media">`);
      const end = pax.indexOf(`</article>`);
      expect(removeElement(pax, media)).toBe(pax.slice(0, start) + pax.slice(end));
    });

    it("refuses unknown ids and the document skeleton", () => {
      expect(() => removeElement(list, 99)).toThrow("no element 99");
      expect(() => removeElement(pax, idOf(pax, "body"))).toThrow("cannot change <body>");
    });

    it("cannot target implicit elements that have no source", () => {
      const table = `<table><tr><td>x</td></tr></table>`;
      expect(locatedElements(table).map((element) => element.tagName)).toEqual(["table", "tr", "td"]);
      expect(() => removeElement(table, 3)).toThrow(SourceError);
    });
  });

  describe("insertHtml", () => {
    it("inserts a line after a whole-line target", () => {
      expect(insertHtml(list, { target: 1, position: "after" }, "<li>x</li>")).toBe(`<ul>\n  <li>a</li>\n  <li>x</li>\n  <li>b</li>\n  <li>c</li>\n</ul>\n`);
    });

    it("inserts a line before a whole-line target", () => {
      expect(insertHtml(list, { target: 1, position: "before" }, "<li>x</li>")).toBe(`<ul>\n  <li>x</li>\n  <li>a</li>\n  <li>b</li>\n  <li>c</li>\n</ul>\n`);
    });

    it("prepends and appends next to the first and last children", () => {
      expect(insertHtml(list, { target: 0, position: "prepend" }, "<li>x</li>")).toBe(`<ul>\n  <li>x</li>\n  <li>a</li>\n  <li>b</li>\n  <li>c</li>\n</ul>\n`);
      expect(insertHtml(list, { target: 0, position: "append" }, "<li>x</li>")).toBe(`<ul>\n  <li>a</li>\n  <li>b</li>\n  <li>c</li>\n  <li>x</li>\n</ul>\n`);
    });

    it("re-indents a multi-line snippet to the insertion point", () => {
      const snippet = `<section>\n      <p>z</p>\n    </section>`;
      expect(insertHtml(nested, { target: 5, position: "after" }, snippet)).toBe(
        nested.replace(`      <p>y</p>\n`, `      <p>y</p>\n      <section>\n        <p>z</p>\n      </section>\n`),
      );
    });

    it("converts tab-indented snippets to the file's indent unit", () => {
      const snippet = `\n\t<section>\n\t\t<p>z</p>\n\n\t</section>\n`;
      expect(insertHtml(list, { target: 3, position: "after" }, snippet)).toBe(
        `<ul>\n  <li>a</li>\n  <li>b</li>\n  <li>c</li>\n  <section>\n    <p>z</p>\n\n  </section>\n</ul>\n`,
      );
    });

    it("indents with tabs in a tab-indented file", () => {
      const tabbed = `<ul>\n\t<li>a</li>\n</ul>`;
      expect(insertHtml(tabbed, { target: 1, position: "after" }, `<li>\n  <b>x</b>\n</li>`)).toBe(`<ul>\n\t<li>a</li>\n\t<li>\n\t\t<b>x</b>\n\t</li>\n</ul>`);
    });

    it("inserts inline next to a target that shares its line", () => {
      expect(insertHtml(`<p>a <b>x</b> c</p>`, { target: 1, position: "after" }, "<i>y</i>")).toBe(`<p>a <b>x</b><i>y</i> c</p>`);
      expect(insertHtml(`<p>a <b>x</b> c</p>`, { target: 1, position: "before" }, "<i>y</i>")).toBe(`<p>a <i>y</i><b>x</b> c</p>`);
    });

    it("keeps the line's indentation on continuation lines of an inline insert", () => {
      expect(insertHtml(`<div>\n  <p>a</p> <p>b</p>\n</div>`, { target: 2, position: "after" }, "<ul>\n  <li>x</li>\n</ul>")).toBe(
        `<div>\n  <p>a</p> <p>b</p><ul>\n    <li>x</li>\n  </ul>\n</div>`,
      );
    });

    it("prepends and appends inline into an inline container", () => {
      expect(insertHtml(`<p>hi</p>`, { target: 0, position: "prepend" }, "<b>x</b>")).toBe(`<p><b>x</b>hi</p>`);
      expect(insertHtml(`<p>hi</p>`, { target: 0, position: "append" }, "<b>x</b>")).toBe(`<p>hi<b>x</b></p>`);
    });

    it("appends a line into an empty line-based container one level deeper", () => {
      expect(insertHtml(`<div>\n</div>`, { target: 0, position: "append" }, "<p>x</p>")).toBe(`<div>\n  <p>x</p>\n</div>`);
      expect(insertHtml(`<div>\n</div>`, { target: 0, position: "prepend" }, "<p>x</p>")).toBe(`<div>\n  <p>x</p>\n</div>`);
    });

    it("opens an empty one-line container onto its own lines", () => {
      const html = `<div>\n  <div data-block="cell"></div>\n</div>`;
      const expected = `<div>\n  <div data-block="cell">\n    <p>x</p>\n  </div>\n</div>`;
      expect(insertHtml(html, { target: 1, position: "append" }, "<p>x</p>")).toBe(expected);
      expect(insertHtml(html, { target: 1, position: "prepend" }, "<p>x</p>")).toBe(expected);
    });

    it("prepends on its own line before leading text", () => {
      expect(insertHtml(`<div>\n  hello <b>x</b>\n</div>`, { target: 0, position: "prepend" }, "<p>y</p>")).toBe(`<div>\n  <p>y</p>\n  hello <b>x</b>\n</div>`);
    });

    it("appends on its own line after trailing text", () => {
      expect(insertHtml(`<div>\n  <b>x</b> text\n</div>`, { target: 0, position: "append" }, "<p>y</p>")).toBe(`<div>\n  <b>x</b> text\n  <p>y</p>\n</div>`);
    });

    it("prepends into an unclosed element at the end of the file", () => {
      expect(insertHtml(`<div>`, { target: 0, position: "prepend" }, "<p>x</p>")).toBe(`<div>\n  <p>x</p>`);
      expect(insertHtml(`<div>\n`, { target: 0, position: "prepend" }, "<p>x</p>")).toBe(`<div>\n  <p>x</p>\n`);
    });

    it("refuses void elements and siblings of the document skeleton", () => {
      expect(() => insertHtml(`<p><img src="a"></p>`, { target: 1, position: "append" }, "<b>x</b>")).toThrow("cannot insert into <img>");
      expect(() => insertHtml(pax, { target: idOf(pax, "body"), position: "after" }, "<p>x</p>")).toThrow("cannot insert after <body>");
    });

    it("appends a cell to a kit grid and changes only the new lines", () => {
      const grid = idWith(kit, "data-block", "grid");
      const after = insertHtml(kit, { target: grid, position: "append" }, `<div data-block="cell">\n  <p>new</p>\n</div>`);
      const anchor = `      <div data-block="cell"><a data-block="embed" data-kind="link" href="https://example.com">example.com</a></div>\n`;
      expect(after).toBe(kit.replace(anchor, `${anchor}      <div data-block="cell">\n        <p>new</p>\n      </div>\n`));
      expect(changedLines(kit, after)).toBe(3);
    });
  });

  describe("duplicateElement", () => {
    it("copies a whole-line element onto the next line", () => {
      expect(duplicateElement(list, 2)).toBe(`<ul>\n  <li>a</li>\n  <li>b</li>\n  <li>b</li>\n  <li>c</li>\n</ul>\n`);
    });

    it("copies an inline element right after itself", () => {
      expect(duplicateElement(`<p><b>x</b> y</p>`, 1)).toBe(`<p><b>x</b><b>x</b> y</p>`);
    });

    it("copies every line of a multi-line element", () => {
      expect(duplicateElement(nested, 1)).toBe(nested.replace(`  </section>\n`, `  </section>\n  <section>\n    <p>x</p>\n  </section>\n`));
    });

    it("copies a gallery image on a real page and adds one line", () => {
      const link = idOf(pax, "a", 3);
      const line = `    <a href="../../images/pax/pax-2022-02-05-06223-rthibodeau.jpg"><img src="../../images/pax/pax-2022-02-05-06223-rthibodeau.jpg" alt="PAX" loading="lazy"></a>\n`;
      const after = duplicateElement(pax, link);
      expect(after).toBe(pax.replace(line, line + line));
      expect(changedLines(pax, after)).toBe(1);
    });
  });

  describe("moveElement", () => {
    it("moves a line before an earlier sibling", () => {
      expect(moveElement(list, 3, { target: 1, position: "before" })).toBe(`<ul>\n  <li>c</li>\n  <li>a</li>\n  <li>b</li>\n</ul>\n`);
    });

    it("moves a line after a later sibling", () => {
      expect(moveElement(list, 1, { target: 3, position: "after" })).toBe(`<ul>\n  <li>b</li>\n  <li>c</li>\n  <li>a</li>\n</ul>\n`);
    });

    it("swaps adjacent siblings in either direction", () => {
      const swapped = `<ul>\n  <li>b</li>\n  <li>a</li>\n  <li>c</li>\n</ul>\n`;
      expect(moveElement(list, 1, { target: 2, position: "after" })).toBe(swapped);
      expect(moveElement(list, 2, { target: 1, position: "before" })).toBe(swapped);
    });

    it("re-indents a multi-line element moved across parents", () => {
      expect(moveElement(nested, 1, { target: 4, position: "append" })).toBe(
        `<div>\n  <aside>\n    <div>\n      <p>y</p>\n      <section>\n        <p>x</p>\n      </section>\n    </div>\n  </aside>\n</div>\n`,
      );
    });

    it("moves a deeper element out to a shallower parent", () => {
      expect(moveElement(nested, 5, { target: 0, position: "prepend" })).toBe(
        `<div>\n  <p>y</p>\n  <section>\n    <p>x</p>\n  </section>\n  <aside>\n    <div>\n    </div>\n  </aside>\n</div>\n`,
      );
    });

    it("leaves the file unchanged when moving the first child to the start or the last to the end of its parent", () => {
      expect(moveElement(list, 1, { target: 0, position: "prepend" })).toBe(list);
      expect(moveElement(list, 3, { target: 0, position: "append" })).toBe(list);
      const only = `<div>\n  <p>x</p>\n</div>\n`;
      expect(moveElement(only, 1, { target: 0, position: "prepend" })).toBe(only);
      expect(moveElement(only, 1, { target: 0, position: "append" })).toBe(only);
    });

    it("moves inline siblings", () => {
      expect(moveElement(`<p><b>1</b><i>2</i></p>`, 1, { target: 2, position: "after" })).toBe(`<p><i>2</i><b>1</b></p>`);
    });

    it("moves an inline element onto its own line", () => {
      expect(moveElement(`<div>\n  <p>a <b>x</b></p>\n  <p>c</p>\n</div>`, 2, { target: 3, position: "after" })).toBe(`<div>\n  <p>a </p>\n  <p>c</p>\n  <b>x</b>\n</div>`);
    });

    it("keeps lines that are shallower than the element as they are", () => {
      const pre = `<div>\n  <pre>a\nb</pre>\n  <section>\n  </section>\n</div>\n`;
      expect(moveElement(pre, 1, { target: 2, position: "append" })).toBe(`<div>\n  <section>\n    <pre>a\nb</pre>\n  </section>\n</div>\n`);
    });

    it("refuses moves into itself or a descendant", () => {
      expect(() => moveElement(nested, 3, { target: 3, position: "after" })).toThrow("cannot move an element into itself");
      expect(() => moveElement(nested, 3, { target: 5, position: "append" })).toThrow("cannot move an element into itself");
    });

    it("moves a kit image from a cell into the band flow", () => {
      const image = idWith(kit, "data-block", "image");
      const text = idWith(kit, "data-block", "text", 1);
      const figure = `<figure data-block="image"><img src="images/x/a.jpg" alt="a" loading="lazy"></figure>`;
      const after = moveElement(kit, image, { target: text, position: "after" });
      expect(after).toBe(
        kit
          .replace(`        ${figure}\n`, "")
          .replace(`text.</p></div>\n`, `text.</p></div>\n    ${figure}\n`),
      );
      expect(changedLines(kit, after)).toBe(2);
    });

    it("swaps the real nav items and back", () => {
      const first = idOf(index, "li", 0);
      const second = idOf(index, "li", 1);
      const moved = moveElement(index, first, { target: second, position: "after" });
      expect(changedLines(index, moved)).toBe(2);
      expect(moveElement(moved, idOf(moved, "li", 1), { target: idOf(moved, "li", 0), position: "before" })).toBe(index);
    });
  });

  describe("wrapElements", () => {
    it("wraps whole lines and indents them like the parent indents its children", () => {
      expect(wrapElements(list, [2, 1], `<div class="g">`, `</div>`)).toBe(
        `<ul>\n  <div class="g">\n    <li>a</li>\n    <li>b</li>\n  </div>\n  <li>c</li>\n</ul>\n`,
      );
    });

    it("keeps an unindented style unindented", () => {
      expect(wrapElements(`<section>\n<p>a</p>\n\n<p>b</p>\n</section>`, [1, 2], `<div>`, `</div>`)).toBe(`<section>\n<div>\n<p>a</p>\n\n<p>b</p>\n</div>\n</section>`);
    });

    it("indents by the file unit when the parent has no source", () => {
      expect(wrapElements(`<p>a</p>\n<p>b</p>\n`, [0, 1], `<div>`, `</div>`)).toBe(`<div>\n  <p>a</p>\n  <p>b</p>\n</div>\n`);
    });

    it("wraps inline elements in place", () => {
      expect(wrapElements(`<p><b>1</b><i>2</i></p>`, [1, 2, 1], `<span>`, `</span>`)).toBe(`<p><span><b>1</b><i>2</i></span></p>`);
    });

    it("refuses empty, non-sibling and non-contiguous selections", () => {
      expect(() => wrapElements(list, [], `<div>`, `</div>`)).toThrow("nothing to wrap");
      expect(() => wrapElements(nested, [2, 5], `<div>`, `</div>`)).toThrow("elements are not siblings");
      expect(() => wrapElements(list, [1, 3], `<div>`, `</div>`)).toThrow("elements are not contiguous");
      expect(() => wrapElements(`<p><b>1</b>text<i>2</i></p>`, [1, 2], `<span>`, `</span>`)).toThrow("elements are not contiguous");
    });

    it("wraps the two columns of a real page and adds two lines", () => {
      const section = `<section class="row third">\n`;
      const after = wrapElements(bio, [idWith(bio, "class", "col media"), idWith(bio, "class", "col text")], `<div data-inner>`, `</div>`);
      expect(after).toBe(bio.replace(section, `${section}<div data-inner>\n`).replace(`</div>\n</section>`, `</div>\n</div>\n</section>`));
      expect(changedLines(bio, after)).toBe(2);
    });
  });

  describe("unwrapElement", () => {
    it("removes the wrapper lines and outdents the children", () => {
      expect(unwrapElement(`<ul>\n  <div class="g">\n    <li>a</li>\n\n    <li>b</li>\n  </div>\n</ul>\n`, 1)).toBe(`<ul>\n  <li>a</li>\n\n  <li>b</li>\n</ul>\n`);
    });

    it("removes only the tags of an inline wrapper", () => {
      expect(unwrapElement(`<p><span><b>1</b></span></p>`, 1)).toBe(`<p><b>1</b></p>`);
    });

    it("removes an empty line-based wrapper", () => {
      expect(unwrapElement(`<div>\n  <div>\n  </div>\n</div>\n`, 1)).toBe(`<div>\n</div>\n`);
    });

    it("keeps a missing final newline missing", () => {
      expect(unwrapElement(`<div>\n  <p>x</p>\n</div>`, 0)).toBe(`<p>x</p>`);
    });

    it("refuses elements without an end tag", () => {
      expect(() => unwrapElement(`<p>a`, 0)).toThrow("cannot unwrap <p>");
      expect(() => unwrapElement(`<img src="a">`, 0)).toThrow("cannot unwrap <img>");
    });
  });

  describe("setStyleProperty", () => {
    const styled = (style: string) => `<header style="${style}"></header>`;

    it("changes one declaration and keeps the others", () => {
      expect(setStyleProperty(styled("--band-h: 120px; color: red"), 0, "--band-h", "200px")).toBe(styled("--band-h: 200px; color: red"));
      expect(setStyleProperty(styled("color: red;--band-h:1px ;"), 0, "--band-h", "2px")).toBe(styled("color: red;--band-h:2px ;"));
    });

    it("adds a declaration", () => {
      expect(setStyleProperty(styled("color: red"), 0, "--band-h", "1px")).toBe(styled("color: red; --band-h: 1px"));
      expect(setStyleProperty(styled("color: red;"), 0, "--band-h", "1px")).toBe(styled("color: red; --band-h: 1px"));
      expect(setStyleProperty(`<header></header>`, 0, "--band-h", "1px")).toBe(styled("--band-h: 1px"));
    });

    it("removes a declaration and drops an emptied style attribute", () => {
      expect(setStyleProperty(styled("--a: 1; --b: 2; --c: 3"), 0, "--b", null)).toBe(styled("--a: 1; --c: 3"));
      expect(setStyleProperty(styled("--a: 1; --b: 2"), 0, "--a", null)).toBe(styled("--b: 2"));
      expect(setStyleProperty(styled("--a: 1; --b: 2"), 0, "--b", null)).toBe(styled("--a: 1"));
      expect(setStyleProperty(styled("--a: 1;"), 0, "--a", null)).toBe(`<header></header>`);
    });

    it("leaves the file alone when removing a missing declaration", () => {
      expect(setStyleProperty(styled("color: red"), 0, "--a", null)).toBe(styled("color: red"));
    });

    it("does not split on semicolons inside urls or strings", () => {
      expect(setStyleProperty(styled("background: url(a;b.png); --x: 1"), 0, "--x", "2")).toBe(styled("background: url(a;b.png); --x: 2"));
      expect(setStyleProperty(`<p style='content: "a;b"; --x: 1'></p>`, 0, "--x", "2")).toBe(`<p style="content: &quot;a;b&quot;; --x: 2"></p>`);
    });

    it("drags the kit header height on one line", () => {
      const after = setStyleProperty(kit, idOf(kit, "header"), "--band-h", "200px");
      expect(after).toBe(kit.replace(`--band-h: 120px`, `--band-h: 200px`));
    });

    it("refuses unknown ids", () => {
      expect(() => setStyleProperty(list, 99, "--a", "1")).toThrow("no element 99");
    });
  });

  describe("round trips", () => {
    it("move then move back restores the file", () => {
      const moved = moveElement(nested, 1, { target: 4, position: "append" });
      const section = idOf(moved, "section");
      expect(moveElement(moved, section, { target: idOf(moved, "aside"), position: "before" })).toBe(nested);
    });

    it("duplicate then remove restores the file", () => {
      expect(removeElement(duplicateElement(nested, 1), 1)).toBe(nested);
    });

    it("wrap then unwrap restores the file", () => {
      expect(unwrapElement(wrapElements(list, [1, 2], `<div>`, `</div>`), 1)).toBe(list);
      expect(unwrapElement(wrapElements(`<p>a</p>`, [0], `<div>`, `</div>`), 0)).toBe(`<p>a</p>`);
    });

    for (const [name, html] of Object.entries(pages)) {
      const elements = locatedElements(html);
      const candidates = elements
        .map((element, id) => ({ element, id }))
        .filter(({ element }) => !["html", "head", "body"].includes(element.tagName));

      it(`removes and duplicates every element of ${name} touching nothing else`, () => {
        for (const { element, id } of candidates) {
          const subtree = elements.filter((other) => inside(other, element));
          const others = elements.filter((other) => !subtree.includes(other)).map(signature);
          const removed = removeElement(html, id);
          expect(locatedElements(removed).map(signature)).toEqual(others);
          const duplicated = duplicateElement(html, id);
          const copies = elements.map(signature);
          copies.splice(id + subtree.length, 0, ...subtree.map(signature));
          expect(locatedElements(duplicated).map(signature)).toEqual(copies);
          expect(removeElement(duplicated, id)).toBe(html);
        }
      });

      it(`wraps and unwraps every body element of ${name}`, () => {
        for (const { element, id } of candidates.filter(({ element }) => !inside(element, elements.find((e) => e.tagName === "head")!))) {
          expect(unwrapElement(wrapElements(html, [id], `<pd-wrap>`, `</pd-wrap>`), id)).toBe(html);
        }
      });

      it(`swaps every pair of whole-line siblings of ${name} and back`, () => {
        let swaps = 0;
        for (const { element, id } of candidates) {
          const siblings = element.parentNode!.childNodes;
          const next = siblings.slice(siblings.indexOf(element) + 1).find((node): node is Element => "tagName" in node);
          if (!next || !wholeLine(html, element) || !wholeLine(html, next)) continue;
          const moved = moveElement(html, id, { target: elements.indexOf(next), position: "after" });
          const size = elements.filter((other) => inside(other, next)).length;
          expect(moveElement(moved, id + size, { target: id, position: "before" })).toBe(html);
          swaps++;
        }
        expect(swaps).toBeGreaterThan(5);
      });
    }
  });
});
