import { describe, expect, it } from "bun:test";
import { mountFrame, shell } from "./richtext/shell.ts";
import { attachEditing, textsOf } from "../../src/ui/editing.ts";
import { editingText, select, selected } from "../../src/ui/selection.ts";

Object.assign(globalThis, { NodeFilter: shell.NodeFilter });

function setup(html: string) {
  const { document } = mountFrame(html);
  const editing = attachEditing(document, { onSaved() {}, onError() {}, onSelect: select });
  const view = document.defaultView as unknown as { MouseEvent: typeof MouseEvent; KeyboardEvent: typeof KeyboardEvent };
  const click = (element: Element) => element.dispatchEvent(new view.MouseEvent("click", { bubbles: true, cancelable: true }));
  const key = (element: Element, name: string) => element.dispatchEvent(new view.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  return { document, editing, click, key };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("editing.ts", () => {
  describe("textsOf", () => {
    it("lists every text node in order", () => {
      const { document } = mountFrame(`<p data-test>a<b>b</b>c</p>`);
      expect(textsOf(document.querySelector("[data-test]")!)).toEqual(["a", "b", "c"]);
    });
  });

  describe("attachEditing", () => {
    it("publishes the text block being edited and keeps its selection ring after Esc", async () => {
      const { document, editing, click, key } = setup(`<div data-pd="1" id="text"><p data-pd="2">one</p><p data-pd="3">two</p></div>`);
      const text = document.getElementById("text")!;
      click(text.querySelector("p")!);
      expect(editingText.value).toBe(text);
      expect(selected.value).toBe(text);
      key(text, "Escape");
      await flush();
      expect(editingText.value).toBeNull();
      expect(text.hasAttribute("data-pd-selected")).toBe(true);
      expect(text.hasAttribute("contenteditable")).toBe(false);
      editing.detach();
      select(null);
    });

    it("clears the edited block when a plain edit is cancelled", () => {
      const { document, editing, click, key } = setup(`<div data-pd="1" id="box">plain <span>text</span> <img></div>`);
      const box = document.getElementById("box")!;
      click(box);
      expect(editingText.value).toBe(box);
      key(box, "Escape");
      expect(editingText.value).toBeNull();
      editing.detach();
      select(null);
    });

    it("clears the edited block when editing is switched off", () => {
      const { document, editing, click } = setup(`<div data-pd="1" id="text"><p data-pd="2">one</p></div>`);
      click(document.querySelector("p")!);
      expect(editingText.value).not.toBeNull();
      editing.setEnabled(false);
      expect(editingText.value).toBeNull();
      editing.detach();
      select(null);
    });
  });
});
