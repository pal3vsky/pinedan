import { signal } from "@preact/signals";
import { select } from "../selection.ts";
import { labelOf, moveTo, target } from "./actions.ts";
import { contextTarget, domTree, isFixed, pickSlot, slotLine } from "./model.ts";
import { frameDocument, say } from "./ops.ts";
import { dropLine, editable } from "./state.ts";

export type ContextMenu = { element: HTMLElement; x: number; y: number };

export const picking = signal<HTMLElement | null>(null);
export const contextMenu = signal<ContextMenu | null>(null);

export function startPick(element = target.peek()) {
  if (!element) return say("Select a block first", true);
  if (isFixed(element)) return say(`The ${labelOf(element)} stays in place`, true);
  contextMenu.value = null;
  picking.value = element;
  element.ownerDocument.documentElement.setAttribute("data-pd-picking", "");
}

export function stopPick() {
  picking.peek()?.ownerDocument.documentElement.removeAttribute("data-pd-picking");
  picking.value = null;
  dropLine.value = null;
}

function slotAt(event: MouseEvent) {
  const source = picking.peek();
  const document = frameDocument.peek();
  if (!source || !document || !source.isConnected) return null;
  return pickSlot(domTree(document), source, event.target as Element, event.clientY);
}

export function attachPick(document: Document, toShell: (x: number, y: number) => { x: number; y: number }) {
  const window = document.defaultView!;
  window.addEventListener(
    "mousemove",
    (event) => {
      if (!picking.peek()) return;
      const slot = slotAt(event);
      dropLine.value = slot ? slotLine(slot) : null;
    },
    true,
  );
  window.addEventListener(
    "click",
    (event) => {
      const source = picking.peek();
      if (!source) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const slot = slotAt(event);
      stopPick();
      if (slot) void moveTo(source, slot);
      else say("Can't put it there", true);
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (!picking.peek() || event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stopPick();
    },
    true,
  );
  window.addEventListener(
    "contextmenu",
    (event) => {
      if (!editable.peek()) return;
      const element = contextTarget(event.target as Element);
      if (!element) return;
      event.preventDefault();
      stopPick();
      select(element);
      contextMenu.value = { element, ...toShell(event.clientX, event.clientY) };
    },
    true,
  );
}
