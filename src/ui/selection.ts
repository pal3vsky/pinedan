import { signal } from "@preact/signals";

export const selected = signal<HTMLElement | null>(null);

export const editingText = signal<HTMLElement | null>(null);

export function select(element: HTMLElement | null) {
  const previous = selected.peek();
  if (previous === element) return;
  previous?.removeAttribute("data-pd-selected");
  element?.setAttribute("data-pd-selected", "");
  selected.value = element;
}

export function parentBlock(element: Element): HTMLElement | null {
  const parent = element.parentElement;
  return parent && parent.tagName !== "HTML" ? parent : null;
}

export function selectParent() {
  const current = selected.peek();
  if (current) select(parentBlock(current));
}

export function crumbLabel(element: Element): string {
  return element.getAttribute("data-block") || element.tagName.toLowerCase();
}

export function ancestry(element: Element): HTMLElement[] {
  const chain: HTMLElement[] = [];
  for (let at: HTMLElement | null = element as HTMLElement; at; at = parentBlock(at)) chain.unshift(at);
  return chain;
}
