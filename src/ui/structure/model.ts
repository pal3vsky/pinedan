import { blockType, blocks, validateInsert, type BlockNode, type NodeType } from "../../core/blocks.ts";
import type { Place } from "../../core/structure.ts";

export type Slot = { parent: Element; index: number };

export type Edge = "top" | "bottom";

export type Choice = { type: NodeType; label: string; icon: string; problem: string | null };

const leafSelector = ["text", "image", "embed", "tabs"].map((type) => `[data-block="${type}"]`).join(",");

export const flowTypes: NodeType[] = ["text", "image", "embed", "grid", "spacer", "divider"];

export function idOf(element: Element): number {
  return Number(element.getAttribute("data-pd"));
}

export function nodeType(element: Element): NodeType {
  const attrs = Array.from(element.attributes, ({ name, value }) => ({ name, value }));
  return blockType({ attrs } as never);
}

export function locatedChildren(element: Element): Element[] {
  return Array.from(element.children).flatMap((child) => (child.hasAttribute("data-pd") ? [child] : locatedChildren(child)));
}

export function locatedParent(element: Element): Element | null {
  return element.parentElement?.closest("[data-pd]") ?? null;
}

export function domTree(document: Document): BlockNode[] {
  const build = (element: Element): BlockNode => ({
    id: idOf(element),
    type: nodeType(element),
    tag: element.tagName.toLowerCase(),
    children: locatedChildren(element).map(build),
    range: { start: 0, end: 0 },
  });
  return [build(document.documentElement)];
}

export function isFlow(element: Element | null): boolean {
  if (!element) return false;
  const type = nodeType(element);
  return type === "inner" || type === "cell";
}

export function isSection(element: Element | null): boolean {
  return !!element && nodeType(element) === "band" && !element.hasAttribute("data-role");
}

export function isFixed(element: Element): boolean {
  return element.tagName === "MAIN" || (nodeType(element) === "band" && element.hasAttribute("data-role"));
}

export function isKitPage(document: Document): boolean {
  return !!document.querySelector('[data-block="band"]');
}

export function actionTarget(element: Element | null): HTMLElement | null {
  if (!element || element.tagName === "HTML" || element.tagName === "BODY") return null;
  const type = nodeType(element);
  if (type === "inner") return element.parentElement;
  if (type !== "raw") return element as HTMLElement;
  return (element.closest(leafSelector) as HTMLElement | null) ?? (element as HTMLElement);
}

export function innerOf(band: Element): Element | null {
  return locatedChildren(band).find((child) => nodeType(child) === "inner") ?? null;
}

export function canDrag(element: Element): boolean {
  return isSection(element) || isFlow(locatedParent(element));
}

export function pathOf(element: Element): number[] {
  const path: number[] = [];
  for (let at: Element | null = element; at; ) {
    const parent = locatedParent(at);
    if (!parent) break;
    path.unshift(locatedChildren(parent).indexOf(at));
    at = parent;
  }
  return path;
}

export function elementAtPath(document: Document, path: number[]): HTMLElement | null {
  let at: Element | undefined = document.documentElement;
  for (const index of path) at = at && locatedChildren(at)[index];
  return (at as HTMLElement | undefined) ?? null;
}

export function slotOf(element: Element, edge: Edge): Slot | null {
  const parent = locatedParent(element);
  if (!parent) return null;
  const index = locatedChildren(parent).indexOf(element);
  return { parent, index: edge === "top" ? index : index + 1 };
}

export function slotPlace({ parent, index }: Slot, moving?: Element): Place {
  const all = locatedChildren(parent);
  const from = moving ? all.indexOf(moving) : -1;
  const children = all.filter((child) => child !== moving);
  const at = from !== -1 && from < index ? index - 1 : index;
  const before = children[at];
  if (before) return { target: idOf(before), position: "before" };
  const last = children.at(-1);
  if (last) return { target: idOf(last), position: "after" };
  return { target: idOf(parent), position: "append" };
}

export function pathAfterMove(moving: number[], parent: number[], index: number): number[] {
  const depth = moving.length - 1;
  const from = moving[depth]!;
  const sameBranch = moving.slice(0, depth).every((step, i) => parent[i] === step);
  const next = [...parent];
  if (sameBranch && parent.length > depth && next[depth]! > from) next[depth]!--;
  const sameParent = sameBranch && parent.length === depth;
  return [...next, sameParent && index > from ? index - 1 : index];
}

export function slotPath(slot: Slot, moving?: Element): number[] {
  const parent = pathOf(slot.parent);
  return moving ? pathAfterMove(pathOf(moving), parent, slot.index) : [...parent, slot.index];
}

export function isNoop(slot: Slot, moving: Element): boolean {
  if (locatedParent(moving) !== slot.parent) return false;
  const index = locatedChildren(slot.parent).indexOf(moving);
  return slot.index === index || slot.index === index + 1;
}

export function moveSlot(element: Element, step: -1 | 1): Slot | null {
  const parent = locatedParent(element);
  if (!parent) return null;
  const siblings = locatedChildren(parent);
  const index = siblings.indexOf(element);
  const next = index + step;
  if (next < 0 || next >= siblings.length) return null;
  return { parent, index: step === -1 ? next : next + 1 };
}

export function pathAfterRemove(element: Element): number[] {
  const path = pathOf(element);
  const parent = locatedParent(element)!;
  const siblings = locatedChildren(parent);
  const index = siblings.indexOf(element);
  if (index < siblings.length - 1) return path;
  if (index > 0) return [...path.slice(0, -1), index - 1];
  return path.slice(0, -1);
}

export function insertProblem(tree: BlockNode[], place: Place, type: NodeType, ignore?: number): string | null {
  return validateInsert(tree, place.target, place.position, type, ignore);
}

export function insertChoices(tree: BlockNode[], slot: Slot, types: NodeType[]): Choice[] {
  const place = slotPlace(slot);
  return types.map((type) => ({ type, label: blocks[type].label, icon: blocks[type].icon, problem: insertProblem(tree, place, type) }));
}

export function insertSlot(document: Document, target: Element | null): Slot | null {
  if (target && isFlow(target)) return { parent: target, index: locatedChildren(target).length };
  if (target && nodeType(target) === "band") {
    const inner = innerOf(target);
    return inner ? { parent: inner, index: locatedChildren(inner).length } : null;
  }
  if (target && isFlow(locatedParent(target))) return slotOf(target, "bottom");
  if (target) return null;
  const last = Array.from(document.querySelectorAll("main > [data-block=band]")).at(-1);
  const inner = last && innerOf(last);
  return inner ? { parent: inner, index: locatedChildren(inner).length } : null;
}

export function sectionSlot(document: Document, target: Element | null): Slot | null {
  const band = target?.closest("main > [data-block=band]");
  if (band) return slotOf(band, "bottom");
  const main = document.querySelector("main[data-pd]");
  return main ? { parent: main, index: locatedChildren(main).length } : null;
}

export function indexAt(parent: Element, y: number): number {
  return locatedChildren(parent).filter((child) => {
    const box = child.getBoundingClientRect();
    return box.top + box.height / 2 < y;
  }).length;
}

export function edgeAt(element: Element, y: number): Edge {
  const box = element.getBoundingClientRect();
  return y < box.top + box.height / 2 ? "top" : "bottom";
}

export function dropSlot(tree: BlockNode[], source: Element, target: Element, y: number): Slot | null {
  if (target === source || source.contains(target)) return null;
  const sourceType = nodeType(source);
  const targetType = nodeType(target);
  let slot: Slot | null = null;
  if (sourceType === "band") slot = isSection(target) ? slotOf(target, edgeAt(target, y)) : null;
  else if (targetType === "band") {
    const inner = innerOf(target);
    slot = inner && { parent: inner, index: indexAt(inner, y) };
  } else if (isFlow(target) && !isFlow(locatedParent(target))) slot = { parent: target, index: indexAt(target, y) };
  else if (isFlow(locatedParent(target))) slot = slotOf(target, edgeAt(target, y));
  if (!slot || isNoop(slot, source)) return null;
  return insertProblem(tree, slotPlace(slot, source), sourceType, idOf(source)) ? null : slot;
}

export type Line = { left: number; width: number; y: number };

export function slotLine({ parent, index }: Slot): Line {
  const box = parent.getBoundingClientRect();
  const style = parent.ownerDocument.defaultView!.getComputedStyle(parent);
  const left = box.left + (parseFloat(style.paddingLeft) || 0);
  const width = Math.max(0, box.width - left + box.left - (parseFloat(style.paddingRight) || 0));
  const children = locatedChildren(parent);
  const before = children[index - 1]?.getBoundingClientRect();
  const after = children[index]?.getBoundingClientRect();
  if (before && after) return { left, width, y: (before.bottom + after.top) / 2 };
  if (after) return { left, width, y: after.top - Math.min(8, (after.top - box.top) / 2) };
  if (before) return { left, width, y: before.bottom + Math.min(8, (box.bottom - before.bottom) / 2) };
  return { left, width, y: box.top + box.height / 2 };
}

const phrasing = new Set(["A", "SPAN", "B", "I", "EM", "STRONG", "U", "SMALL", "LABEL", "BUTTON", "P", "H1", "H2", "H3", "H4", "H5", "H6", "FIGCAPTION"]);

function rawSlot(tree: BlockNode[], source: Element, target: Element, y: number): Slot | null {
  if (nodeType(target) !== "raw" || target === source || source.contains(target) || phrasing.has(locatedParent(target)?.tagName ?? "")) return null;
  const slot = slotOf(target, edgeAt(target, y));
  if (!slot || isNoop(slot, source)) return null;
  return insertProblem(tree, slotPlace(slot, source), nodeType(source), idOf(source)) ? null : slot;
}

export function pickSlot(tree: BlockNode[], source: Element, target: Element, y: number): Slot | null {
  if (source.contains(target)) return null;
  for (let at: Element | null = target; at && at.tagName !== "BODY" && at.tagName !== "HTML"; at = locatedParent(at)) {
    if (locatedParent(at) === locatedParent(source) && isNoop(slotOf(at, edgeAt(at, y))!, source)) return null;
    const slot = dropSlot(tree, source, at, y) ?? rawSlot(tree, source, at, y);
    if (slot) return slot;
  }
  return null;
}

export function contextTarget(element: Element | null): HTMLElement | null {
  const block = actionTarget(element);
  const image = element?.closest("img");
  if (image && image.hasAttribute("data-pd") && block && nodeType(block) === "raw") {
    const link = image.parentElement;
    const wrapped = link?.tagName === "A" && link.hasAttribute("data-pd") && link.children.length === 1 && !link.textContent?.trim();
    return wrapped ? link : image;
  }
  return block;
}
