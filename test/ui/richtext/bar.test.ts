import { describe, expect, it } from "bun:test";
import { mountFrame, shell } from "./shell.ts";

const { startRichText } = await import("../../../src/ui/richtext/richtext.ts");
const { showFormatBar } = await import("../../../src/ui/richtext/bar.ts");

function rect(top: number, left: number, width: number, height: number) {
  return () => ({ top, left, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;
}

function setup(html: string) {
  const { frame, document } = mountFrame(html);
  const element = document.querySelector("[data-test]") as HTMLElement;
  const outcome: { committed?: string; cancelled?: boolean } = {};
  const handle = startRichText(element, { onCommit: (inner) => (outcome.committed = inner), onCancel: () => (outcome.cancelled = true) });
  const bar = showFormatBar(handle, frame);
  const button = (name: string) => bar.element.querySelector(`[data-command="${name}"]`) as HTMLButtonElement;
  const input = bar.element.querySelector("input")!;
  return { frame, element, handle, bar, button, input, outcome };
}

function key(target: EventTarget, key: string) {
  target.dispatchEvent(new shell.KeyboardEvent("keydown", { key, cancelable: true }) as unknown as Event);
}

describe("bar.ts", () => {
  describe("showFormatBar", () => {
    it("renders every command with an icon in the shell document", () => {
      const { bar, handle } = setup(`<div data-test><p>hello world</p></div>`);
      expect(bar.element.ownerDocument).toBe(shell.document as unknown as Document);
      expect([...bar.element.querySelectorAll("button")].map((button) => button.dataset.command)).toEqual([
        "bold",
        "italic",
        "underline",
        "link",
        "align-left",
        "align-center",
        "align-right",
        "heading",
        "bullet-list",
        "ordered-list",
      ]);
      expect(bar.element.querySelectorAll("button svg").length).toBe(10);
      expect(shell.document.querySelectorAll("style[data-pd-format-bar]").length).toBe(1);
      handle.cancel();
    });

    it("shows only the inline commands for a lone paragraph", () => {
      const { bar, handle } = setup(`<p data-test>hello</p>`);
      expect(bar.element.querySelectorAll("button").length).toBe(4);
      handle.cancel();
    });

    it("runs commands and reflects the active state", () => {
      const { button, handle } = setup(`<div data-test><p>hello world</p></div>`);
      handle.editor.commands.setTextSelection({ from: 1, to: 6 });
      const mousedown = new shell.MouseEvent("mousedown", { cancelable: true });
      button("bold").dispatchEvent(mousedown as unknown as Event);
      expect(mousedown.defaultPrevented).toBe(true);
      for (const name of ["bold", "italic", "underline", "align-right"]) button(name).click();
      expect(button("bold").getAttribute("aria-pressed")).toBe("true");
      expect(button("italic").getAttribute("aria-pressed")).toBe("true");
      expect(button("align-right").getAttribute("aria-pressed")).toBe("true");
      expect(button("align-left").getAttribute("aria-pressed")).toBe("false");
      button("align-center").click();
      button("align-left").click();
      button("bullet-list").click();
      expect(button("bullet-list").getAttribute("aria-pressed")).toBe("true");
      button("ordered-list").click();
      expect(button("ordered-list").getAttribute("aria-pressed")).toBe("true");
      handle.cancel();
    });

    it("cycles paragraph, heading 1, 2, 3 and back", () => {
      const { button, handle } = setup(`<div data-test><p>hello</p></div>`);
      const levels = [];
      for (let i = 0; i < 4; i++) {
        button("heading").click();
        levels.push(handle.state().heading);
      }
      expect(levels).toEqual([1, 2, 3, "paragraph"]);
      expect(button("heading").getAttribute("aria-pressed")).toBe("false");
      handle.cancel();
    });

    it("asks for a link address in the bar while holding the edit open", () => {
      const { button, handle, input } = setup(`<div data-test><p>hello world</p></div>`);
      handle.editor.commands.setTextSelection({ from: 7, to: 12 });
      button("link").click();
      expect(input.hidden).toBe(false);
      input.value = " https://example.com ";
      key(input, "Enter");
      expect(input.hidden).toBe(true);
      expect(handle.state().link).toBe("https://example.com");
      expect(button("link").getAttribute("aria-pressed")).toBe("true");
      button("link").click();
      expect(input.value).toBe("https://example.com");
      input.value = "";
      key(input, "Enter");
      expect(handle.state().link).toBeNull();
      button("link").click();
      key(input, "Escape");
      key(input, "a");
      expect(input.hidden).toBe(true);
      input.dispatchEvent(new shell.FocusEvent("blur") as unknown as Event);
      handle.cancel();
    });

    it("commits the edit when the link field loses focus unanswered", () => {
      const { button, input, outcome, bar } = setup(`<div data-test><p>hello</p></div>`);
      button("bold").click();
      button("link").click();
      input.dispatchEvent(new shell.FocusEvent("blur") as unknown as Event);
      expect(outcome.cancelled).toBe(true);
      expect(bar.element.isConnected).toBe(false);
    });

    it("sits above the element, offset by the frame, or below it when there is no room", () => {
      const { frame, element, bar, handle } = setup(`<div data-test><p>hello</p></div>`);
      frame.getBoundingClientRect = rect(100, 50, 800, 600);
      element.getBoundingClientRect = rect(200, 10, 300, 40);
      bar.update();
      expect([bar.element.style.top, bar.element.style.left]).toEqual(["292px", "60px"]);
      element.getBoundingClientRect = rect(-50, 2000, 300, 40);
      frame.contentWindow!.dispatchEvent(new shell.Event("scroll") as unknown as Event);
      expect([bar.element.style.top, bar.element.style.left]).toEqual(["98px", "850px"]);
      handle.cancel();
      expect(bar.element.isConnected).toBe(false);
    });
  });
});
