import type { Dnd } from "./frame.ts";
import { moveTo } from "./actions.ts";
import { canDrag, domTree, dropSlot, isFlow, nodeType, slotLine, type Slot } from "./model.ts";
import { dragging, dropLine } from "./state.ts";

type Target = { element: Element; slot: Slot | null };

function candidates(document: Document): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-pd]")).filter((element) => nodeType(element) !== "raw" && canDrag(element));
}

function targets(document: Document): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-pd]")).filter(
    (element) => nodeType(element) === "band" || isFlow(element) || canDrag(element),
  );
}

export function frameDnd(document: Document): Dnd | null {
  return ((document.defaultView as unknown as { __pinedanDnd?: Dnd } | null)?.__pinedanDnd) ?? null;
}

export function attachDrag(document: Document, dnd: Dnd): () => void {
  const tree = domTree(document);
  const blocks = candidates(document);
  let found: Target | null = null;

  const resolve = (source: Element, elements: Element[], y: number): Target | null => {
    for (const element of elements) {
      const slot = dropSlot(tree, source, element, y);
      if (slot) return { element, slot };
    }
    return null;
  };

  const update = (source: Element, elements: Element[], y: number) => {
    found = resolve(source, elements, y);
    dropLine.value = found?.slot ? slotLine(found.slot) : null;
  };

  const lockDuringEdit = (event: FocusEvent) => {
    const editing = (event.target as HTMLElement).isContentEditable && event.type === "focusin";
    for (const block of blocks) if (block.contains(event.target as Node)) block.draggable = !editing;
  };
  document.addEventListener("focusin", lockDuringEdit);
  document.addEventListener("focusout", lockDuringEdit);

  const cleanup = dnd.combine(
    ...blocks.map((element) =>
      dnd.draggable({
        element,
        canDrag: () => !element.querySelector("[contenteditable]") && !element.isContentEditable,
        onDragStart: () => (dragging.value = true),
      }),
    ),
    ...targets(document).map((element) => dnd.dropTargetForElements({ element, canDrop: ({ source }) => !source.element.contains(element) })),
    dnd.monitorForElements({
      onDrag: ({ source, location }) => update(source.element, location.current.dropTargets.map((target) => target.element), location.current.input.clientY),
      onDropTargetChange: ({ source, location }) =>
        update(source.element, location.current.dropTargets.map((target) => target.element), location.current.input.clientY),
      onDrop: ({ source }) => {
        const drop = found;
        found = null;
        dropLine.value = null;
        dragging.value = false;
        if (drop?.slot) void moveTo(source.element, drop.slot);
      },
    }),
  );
  return () => {
    cleanup();
    document.removeEventListener("focusin", lockDuringEdit);
    document.removeEventListener("focusout", lockDuringEdit);
  };
}
