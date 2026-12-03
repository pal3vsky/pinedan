import { computed } from "@preact/signals";
import { blocks } from "../../core/blocks.ts";
import type { Align } from "../../kit/templates.ts";
import { selected } from "../selection.ts";
import { alignOp, canAlign, spacingOp, type Spacing } from "../layout/align.ts";
import { gridSize, planResize, sizeLabel, type Size } from "../layout/grid.ts";
import {
  actionTarget,
  idOf,
  isFixed,
  isNoop,
  locatedChildren,
  locatedParent,
  moveSlot,
  nodeType,
  pathAfterRemove,
  pathOf,
  slotPath,
  slotPlace,
  type Slot,
} from "./model.ts";
import { run, say } from "./ops.ts";

export const target = computed(() => {
  const element = selected.value;
  return element?.isConnected ? actionTarget(element) : null;
});

export function labelOf(element: Element): string {
  const type = nodeType(element);
  if (type === "band") return element.getAttribute("data-role") ?? "section";
  if (type !== "raw") return blocks[type].label.toLowerCase();
  const lone = element.tagName === "IMG" || (element.children.length === 1 && element.children[0]!.tagName === "IMG" && !element.textContent?.trim());
  return lone ? "image" : element.tagName.toLowerCase();
}

function current(): HTMLElement | null {
  const element = target.peek();
  if (!element) say("Select a block first", true);
  return element;
}

function movable(element: HTMLElement | null): HTMLElement | null {
  if (element && isFixed(element)) {
    say(`The ${labelOf(element)} stays in place`, true);
    return null;
  }
  return element;
}

export function insertAt(slot: Slot, html: string, label: string) {
  const place = slotPlace(slot);
  return run({ ops: [{ kind: "insert", ...place, html }], select: slotPath(slot), message: `Added ${label}` });
}

export function removeBlock(target = current()) {
  const element = movable(target);
  if (!element) return;
  const path = pathOf(element);
  return run({ ops: [{ kind: "remove", id: idOf(element) }], select: pathAfterRemove(element), message: `Deleted ${labelOf(element)}`, undo: path });
}

export function duplicateBlock(target = current()) {
  const element = movable(target);
  if (!element) return;
  const path = pathOf(element);
  return run({ ops: [{ kind: "duplicate", id: idOf(element) }], select: [...path.slice(0, -1), path.at(-1)! + 1], message: `Duplicated ${labelOf(element)}` });
}

export function moveTo(element: Element, slot: Slot) {
  if (isNoop(slot, element)) return;
  const place = slotPlace(slot, element);
  return run({ ops: [{ kind: "move", id: idOf(element), ...place }], select: slotPath(slot, element), message: `Moved ${labelOf(element)}` });
}

export function moveBlock(step: -1 | 1, target = current()) {
  const element = movable(target);
  if (!element) return;
  const slot = moveSlot(element, step);
  if (!slot) return say(step === -1 ? "Already at the top" : "Already at the bottom");
  return moveTo(element, slot);
}

export function alignBlock(align: Align, element = current()) {
  if (!element) return;
  if (!canAlign(element)) return say(`${labelOf(element)} always spans the full width`, true);
  return run({ ops: [alignOp(element, align)], select: null, message: `Aligned ${align}` });
}

export function spaceBand(spacing: Spacing, element = current()) {
  const band = element?.closest("[data-block=band]");
  if (!band) return say("Select a section first", true);
  return run({ ops: [spacingOp(band, spacing)], select: null, message: "Spacing changed" });
}

export function gridOf(element: Element | null): HTMLElement | null {
  return (element?.closest('[data-block="grid"]') as HTMLElement | null) ?? null;
}

export function gridShape(grid: Element): Size {
  return gridSize(Number(grid.getAttribute("data-cols") ?? 1), locatedChildren(grid).length);
}

export function resizeGrid(grid: Element, size: Size) {
  const cells = locatedChildren(grid).map((cell) => ({ id: idOf(cell), empty: !cell.children.length && !cell.textContent?.trim() }));
  const plan = planResize({ id: idOf(grid), cols: Number(grid.getAttribute("data-cols") ?? 1), cells }, size);
  if (plan.error !== undefined) return say(plan.error, true);
  if (!plan.ops.length) return;
  return run({ ops: plan.ops, select: pathOf(grid), message: `Grid is ${sizeLabel(size)}` });
}

export function stepGrid(change: Partial<Size> | ((size: Size) => Size), element = current()) {
  const grid = gridOf(element);
  if (!grid) return say("Select a grid first", true);
  const size = gridShape(grid);
  return resizeGrid(grid, typeof change === "function" ? change(size) : { ...size, ...change });
}

export function setHeaderHeight(header: Element, height: number | null) {
  return run({
    ops: [{ kind: "style", id: idOf(header), prop: "--band-h", value: height === null ? null : `${height}px` }],
    select: null,
    message: height === null ? "Header height reset" : `Header ${height}px`,
  });
}

export function parentTarget(element: Element): HTMLElement | null {
  const parent = locatedParent(element);
  return parent ? actionTarget(parent) : null;
}
