import { describe, expect, it } from "bun:test";
import { innerOf, replaceInner } from "../../../src/core/inner.ts";
import { annotate, locatedElements } from "../../../src/core/source.ts";
import { mountFrame } from "./shell.ts";

const { isRichTextSafe, richTextTarget, sanitizePaste, serialize, startRichText } = await import("../../../src/ui/richtext/richtext.ts");

const fixtures = `${import.meta.dir}/../../core/fixtures`;
const pages = await Promise.all(["index.html", "other.html", "bio--contact.html"].map((name) => Bun.file(`${fixtures}/${name}`).text()));

type Outcome = { committed?: string; base?: string; cancelled?: boolean };

function begin(html: string, selector = "[data-test]", at?: { x: number; y: number }) {
  const { document } = mountFrame(html);
  const element = document.querySelector(selector) as HTMLElement;
  const outcome: Outcome = {};
  const original = element.outerHTML;
  const handle = startRichText(element, {
    onCommit: (inner, base) => Object.assign(outcome, { committed: inner, base }),
    onCancel: () => (outcome.cancelled = true),
    at,
  });
  return { document, element, handle, outcome, original };
}

function press(element: HTMLElement, key: string, init: KeyboardEventInit = {}) {
  const view = element.ownerDocument.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent };
  element.dispatchEvent(new view.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
}

function selectText(handle: ReturnType<typeof begin>["handle"], text: string) {
  let found = -1;
  handle.editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text);
  });
  handle.editor.commands.setTextSelection({ from: found, to: found + text.length });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function textColumns(html: string): number[] {
  return locatedElements(html).flatMap((element, id) =>
    element.tagName === "div" && element.attrs.some((attr) => attr.name === "class" && attr.value === "col text") ? [id] : [],
  );
}

describe("richtext.ts", () => {
  describe("isRichTextSafe", () => {
    it("accepts the text subset and refuses anything else", () => {
      const { document } = mountFrame(`<div id="a"><p><strong><u>x</u></strong><br><a href="#">y</a></p><ul><li>z</li></ul></div><div id="b"><p><img src="a.jpg"></p></div>`);
      expect(isRichTextSafe(document.getElementById("a")!)).toBe(true);
      expect(isRichTextSafe(document.getElementById("b")!)).toBe(false);
    });
  });

  describe("richTextTarget", () => {
    const { document } = mountFrame(
      `<div id="col"><p id="p1"><strong id="s">a</strong></p><p>b</p><ul id="list"><li id="li">c</li></ul></div>` +
        `<div id="mixed"><p id="p2">d</p><figure></figure></div><div id="unsafe"><p id="p3">e<img src="x.jpg"></p></div><p id="loose">f</p>`,
    );
    const target = (id: string) => richTextTarget(document.getElementById(id))?.id;

    it("picks the container whose children are all text blocks", () => {
      expect(target("s")).toBe("col");
      expect(target("li")).toBe("col");
    });

    it("falls back to the paragraph itself when the container holds other blocks", () => {
      expect(target("p2")).toBe("p2");
      expect(target("loose")).toBe("loose");
    });

    it("refuses content outside the subset and non-text targets", () => {
      expect(target("p3")).toBeUndefined();
      expect(richTextTarget(null)).toBeNull();
      expect(target("mixed")).toBeUndefined();
    });
  });

  describe("sanitizePaste", () => {
    it("drops every attribute except link targets", () => {
      expect(sanitizePaste(`<p style="color:red" class="x"><a href="https://a.b" target="_blank" style="x">a</a><span data-x="1">b</span></p>`)).toBe(
        `<p><a href="https://a.b">a</a><span>b</span></p>`,
      );
    });
  });

  describe("serialize", () => {
    it("reproduces every real text column exactly, apart from the newlines between paragraphs", () => {
      let columns = 0;
      for (const page of pages) {
        for (const id of textColumns(page)) {
          const inner = innerOf(page, id);
          const { handle } = begin(`<div data-test>${inner}</div>`);
          expect(serialize(handle.editor)).toBe(inner.replace(/>\s+</g, "><").trim());
          handle.cancel();
          columns++;
        }
      }
      expect(columns).toBeGreaterThan(15);
    });

    it("writes list items without a wrapping paragraph", () => {
      const { handle } = begin(`<div data-test><ul><li>a</li><li>b<ol><li>c</li></ol></li></ul></div>`);
      expect(serialize(handle.editor)).toBe(`<ul><li>a</li><li>b<ol><li>c</li></ol></li></ul>`);
    });
  });

  describe("startRichText", () => {
    const column = `<div class="col text" data-pd="7" data-test><p data-pd="8"><strong data-pd="9"><u data-pd="10">beamscriber</u> [2023]</strong></p>\n<p data-pd="11">a box of lasers, haze &amp; 1-way mirrors</p>\n<p data-pd="12">Special thanks:<br data-pd="13">Matt Silverstein</p></div>`;

    it("mounts on the element itself, keeping its tag and attributes", () => {
      const { element, handle } = begin(column);
      expect(element.getAttribute("contenteditable")).toBe("true");
      expect(element.className).toContain("col text");
      expect(element.querySelector("p")!.textContent).toBe("beamscriber [2023]");
      expect(element.ownerDocument.querySelector("style[data-pinedan]")).not.toBeNull();
      handle.cancel();
    });

    it("restores the original markup and attributes on Escape", async () => {
      const { element, handle, outcome, original } = begin(column);
      handle.editor.commands.insertContent("junk");
      press(element, "Escape");
      await flush();
      expect(outcome).toEqual({ cancelled: true });
      expect(element.outerHTML).toBe(original);
      expect(element.ownerDocument.querySelector("style[data-pinedan]")).toBeNull();
    });

    it("leaves the selection ring that was set during the edit", () => {
      const { element, handle } = begin(column);
      element.setAttribute("data-pd-selected", "");
      handle.cancel();
      expect(element.hasAttribute("data-pd-selected")).toBe(true);
      expect(element.hasAttribute("contenteditable")).toBe(false);
    });

    it("commits on blur with the new inner html and the editor's view of the original", async () => {
      const { element, handle, outcome } = begin(column);
      selectText(handle, "lasers");
      handle.editor.commands.insertContent("beams");
      element.dispatchEvent(new (element.ownerDocument.defaultView as any).FocusEvent("blur"));
      await flush();
      expect(outcome.base).toBe(`<p><strong><u>beamscriber</u> [2023]</strong></p><p>a box of lasers, haze &amp; 1-way mirrors</p><p>Special thanks:<br>Matt Silverstein</p>`);
      expect(outcome.committed).toBe(outcome.base!.replace("lasers", "beams"));
      expect(element.innerHTML).toBe(outcome.committed!);
      expect(element.hasAttribute("contenteditable")).toBe(false);
      expect(element.getAttribute("class")).toBe("col text");
    });

    it("does not commit on blur while held", async () => {
      const { element, handle, outcome } = begin(column);
      handle.hold(true);
      element.dispatchEvent(new (element.ownerDocument.defaultView as any).FocusEvent("blur"));
      await flush();
      expect(outcome).toEqual({});
      handle.hold(false);
      handle.commit();
      expect(outcome).toEqual({ cancelled: true });
    });

    it("saves a one-word edit on a real page as a one-line diff", () => {
      const page = pages[0]!;
      const id = textColumns(page)[2]!;
      const { document } = mountFrame("");
      document.body.innerHTML = annotate(page).match(new RegExp(`<div data-pd="${id}"[\\s\\S]*?</div>`))![0];
      const element = document.querySelector(`[data-pd="${id}"]`) as HTMLElement;
      let saved = "";
      const handle = startRichText(element, { onCommit: (inner, base) => (saved = replaceInner(page, id, inner, base)), onCancel: () => {} });
      selectText(handle, "interactive installation");
      handle.editor.commands.insertContent("immersive installation");
      handle.commit();
      const changed = saved.split("\n").filter((line, index) => line !== page.split("\n")[index]);
      expect(changed).toEqual([page.split("\n").find((line) => line.includes("interactive installation"))!.replace("interactive installation", "immersive installation")]);
    });

    it("applies marks, links, headings, alignment and lists in block mode", () => {
      const { handle } = begin(column);
      selectText(handle, "beamscriber");
      handle.italic();
      selectText(handle, "haze");
      handle.bold();
      handle.underline();
      expect(handle.state()).toMatchObject({ bold: true, underline: true, italic: false, link: null, heading: "paragraph", blocks: true });
      handle.link("https://example.com");
      expect(handle.state().link).toBe("https://example.com");
      handle.link(null);
      expect(handle.state().link).toBeNull();
      handle.heading(2);
      expect(handle.state().heading).toBe(2);
      handle.heading("paragraph");
      handle.align("center");
      expect(handle.state().align).toBe("center");
      handle.align("left");
      expect(handle.state().align).toBe("left");
      selectText(handle, "Matt");
      handle.bulletList();
      expect(handle.state().bulletList).toBe(true);
      handle.orderedList();
      expect(handle.state()).toMatchObject({ orderedList: true, bulletList: false, heading: "paragraph" });
      expect(serialize(handle.editor)).toBe(
        `<p><strong><em><u>beamscriber</u></em> [2023]</strong></p><p>a box of lasers, <strong><u>haze</u></strong> &amp; 1-way mirrors</p><ol><li>Special thanks:<br>Matt Silverstein</li></ol>`,
      );
      handle.cancel();
    });

    it("inserts the address as linked text when nothing is selected", () => {
      const { handle } = begin(`<div data-test><p>see</p></div>`);
      handle.link("https://a.b");
      expect(serialize(handle.editor)).toBe(`<p>see<a href="https://a.b">https://a.b</a></p>`);
    });

    it("keeps existing link attributes and adds none of its own", () => {
      const { handle } = begin(`<div data-test><p><a href="x.html" target="_blank">x</a> <a href="y.html">y</a></p></div>`);
      expect(serialize(handle.editor)).toBe(`<p><a target="_blank" href="x.html">x</a> <a href="y.html">y</a></p>`);
    });

    it("edits a lone paragraph inline, where Enter commits and Shift+Enter breaks the line", async () => {
      const { element, handle, outcome } = begin(`<p data-test>Special thanks:</p>`);
      expect(handle.state()).toMatchObject({ blocks: false, heading: null, align: "left" });
      handle.heading(1);
      handle.align("center");
      handle.bulletList();
      handle.orderedList();
      handle.editor.commands.setTextSelection(handle.editor.state.doc.content.size);
      press(element, "Enter", { shiftKey: true });
      handle.editor.commands.insertContent("Dan Rome");
      press(element, "Enter");
      await flush();
      expect(outcome.committed).toBe("Special thanks:<br>Dan Rome");
      expect(element.outerHTML).toBe(`<p data-test="">Special thanks:<br>Dan Rome</p>`);
    });

    it("splits paragraphs on Enter in block mode", () => {
      const { element, handle } = begin(`<div data-test><p>ab</p></div>`);
      handle.editor.commands.setTextSelection(2);
      press(element, "Enter");
      expect(serialize(handle.editor)).toBe(`<p>a</p><p>b</p>`);
      handle.cancel();
    });

    it("reads the element's own alignment as the default", () => {
      const { handle } = begin(`<div data-test style="text-align: center"><p>a</p></div>`);
      expect(handle.state().align).toBe("center");
      handle.align("center");
      expect(serialize(handle.editor)).toBe(`<p>a</p>`);
      handle.align("right");
      expect(serialize(handle.editor)).toBe(`<p style="text-align: right;">a</p>`);
      handle.cancel();
      const right = begin(`<div data-test style="text-align: end"><p>a</p></div>`);
      expect(right.handle.state().align).toBe("right");
      right.handle.cancel();
    });

    it("notifies subscribers on every change until they unsubscribe", () => {
      const { handle } = begin(column);
      let calls = 0;
      const unsubscribe = handle.subscribe(() => calls++);
      handle.bold();
      const seen = calls;
      unsubscribe();
      handle.bold();
      expect(seen).toBeGreaterThan(0);
      expect(calls).toBe(seen);
      handle.focus();
      handle.cancel();
    });

    it("places the caret at the given point when it can", () => {
      const { handle } = begin(column, "[data-test]", { x: 0, y: 0 });
      expect(handle.editor.state.selection.from).toBeGreaterThan(0);
      handle.cancel();
    });

    it("ignores a second finish", () => {
      const { handle, outcome } = begin(column);
      handle.cancel();
      handle.commit();
      expect(outcome).toEqual({ cancelled: true });
    });
  });
});
