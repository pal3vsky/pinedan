import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { annotate } from "../../../src/core/source.ts";
import { select, selected } from "../../../src/ui/selection.ts";
import { connect, frameDocument } from "../../../src/ui/structure/ops.ts";
import { attachPick, contextMenu, picking, startPick, stopPick } from "../../../src/ui/structure/pick.ts";
import { dropLine, editable } from "../../../src/ui/structure/state.ts";

const html = `<!doctype html><html><head></head><body><main><h1>A</h1><div class="grid"><a href="a.jpg"><img src="a.jpg"></a><a href="b.jpg"><img src="b.jpg"></a></div></main></body></html>`;
const realFetch = globalThis.fetch;
let window: Window;
let document: Document;
let bodies: any[];
let said: [string, boolean][];

function one(selector: string, nth = 0): HTMLElement {
  return document.querySelectorAll<HTMLElement>(selector)[nth]!;
}

function fire(target: Element, type: string, init: Record<string, unknown> = {}) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: 5, clientY: 30, ...init });
  target.dispatchEvent(event as unknown as Event);
  return event;
}

beforeEach(() => {
  bodies = [];
  said = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init!.body)));
    return Response.json({ file: "index.html", hash: "next" });
  }) as typeof fetch;
  connect({ say: (text, error = false) => said.push([text, error]), changed: () => {} });
  window = new Window({ url: "http://localhost/index.html" });
  Object.defineProperty(window.location, "reload", { value: () => {} });
  window.document.write(annotate(html));
  document = window.document as unknown as Document;
  frameDocument.value = document;
  one("h1").getBoundingClientRect = () => ({ top: 0, height: 40, bottom: 40, left: 0, width: 100, right: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  attachPick(document, (x, y) => ({ x: x + 100, y: y + 100 }));
  editable.value = true;
  stopPick();
  contextMenu.value = null;
  select(null);
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("pick.ts", () => {
  describe("startPick", () => {
    it("enters pick mode for the selected block", () => {
      select(one("a", 1));
      startPick();
      expect(picking.value).toBe(one("a", 1));
      expect(document.documentElement.hasAttribute("data-pd-picking")).toBe(true);
    });

    it("needs a movable selection", () => {
      startPick();
      startPick(one("main"));
      expect(said).toEqual([
        ["Select a block first", true],
        ["The main stays in place", true],
      ]);
      expect(picking.value).toBeNull();
    });
  });

  describe("stopPick", () => {
    it("leaves pick mode", () => {
      startPick(one("a", 1));
      stopPick();
      expect(picking.value).toBeNull();
      expect(document.documentElement.hasAttribute("data-pd-picking")).toBe(false);
    });
  });

  describe("attachPick", () => {
    it("shows where the block would land and moves it on click", async () => {
      startPick(one("a", 1));
      fire(one("h1"), "mousemove");
      expect(dropLine.value).not.toBeNull();
      const click = fire(one("h1"), "click");
      expect(click.defaultPrevented).toBe(true);
      await Bun.sleep(1);
      expect(bodies[0].op).toMatchObject({ kind: "move", target: Number(one(".grid").dataset.pd), position: "before" });
      expect(picking.value).toBeNull();
    });

    it("says when the spot is not allowed", () => {
      startPick(one("a", 1));
      fire(one("img", 1), "mousemove");
      expect(dropLine.value).toBeNull();
      fire(one("img", 1), "click");
      expect(said).toEqual([["Can't put it there", true]]);
    });

    it("cancels with Esc and ignores events outside pick mode", () => {
      fire(one("h1"), "click");
      fire(one("h1"), "mousemove");
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
      startPick(one("a", 1));
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "x", bubbles: true }) as unknown as Event);
      expect(picking.value).toBe(one("a", 1));
      document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
      expect(picking.value).toBeNull();
      expect(bodies).toEqual([]);
    });

    it("opens the block menu on right-click in edit mode", () => {
      const event = fire(one("img"), "contextmenu", { clientX: 10, clientY: 20 });
      expect(event.defaultPrevented).toBe(true);
      expect(contextMenu.value).toEqual({ element: one("a"), x: 110, y: 120 });
      expect(selected.value).toBe(one("a"));
    });

    it("leaves right-click alone in browse mode and on the page itself", () => {
      editable.value = false;
      expect(fire(one("img"), "contextmenu").defaultPrevented).toBe(false);
      editable.value = true;
      expect(fire(document.body, "contextmenu").defaultPrevented).toBe(false);
      expect(contextMenu.value).toBeNull();
    });
  });
});
