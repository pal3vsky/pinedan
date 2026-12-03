export type Position = "before" | "after" | "append";

export type Place = { target: HTMLElement; position: Position };

export type DropTarget = { kind: "replace"; image: HTMLImageElement } | { kind: "insert"; place: Place };

export type Middle = (element: Element) => number;

const leafBlocks = new Set(["text", "image", "embed", "tabs", "spacer", "divider"]);
export const flowBlocks = new Set(["cell", "gallery"]);
const flowTags = new Set(["DIV", "SECTION", "MAIN", "ARTICLE", "ASIDE"]);

function located(element: Element | null): element is HTMLElement {
  return !!element && element.hasAttribute("data-pd");
}

function middleOf(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.top + box.height / 2;
}

export function isFlow(element: Element | null): boolean {
  if (!located(element)) return false;
  if (element.hasAttribute("data-inner")) return true;
  const block = element.getAttribute("data-block");
  if (block !== null) return flowBlocks.has(block);
  const owner = element.closest("[data-block]");
  if (owner && leafBlocks.has(owner.getAttribute("data-block")!)) return false;
  return flowTags.has(element.tagName);
}

export function imageOf(element: Element | null): HTMLImageElement | null {
  if (!element) return null;
  if (element.tagName === "IMG") return element as HTMLImageElement;
  const figure = element.closest('[data-block="image"]');
  if (figure) return figure.querySelector("img");
  const children = [...element.children];
  if (element.tagName === "A" && children.length === 1 && children[0]!.tagName === "IMG") return children[0] as HTMLImageElement;
  return null;
}

export function embedOf(element: Element | null): HTMLElement | null {
  if (!element) return null;
  const block = element.closest<HTMLElement>('[data-block="embed"]');
  if (block) return block;
  if (element.tagName === "IFRAME") return element as HTMLElement;
  const children = [...element.children];
  return children.length === 1 && children[0]!.tagName === "IFRAME" ? (element as HTMLElement) : null;
}

function placeInside(container: HTMLElement, y: number, middle: Middle): Place {
  const children = [...container.children].filter(located);
  const next = children.find((child) => middle(child) > y);
  if (next) return { target: next, position: "before" };
  const last = children.at(-1);
  return last ? { target: last, position: "after" } : { target: container, position: "append" };
}

export function dropTarget(hit: Element | null, y: number, middle: Middle = middleOf): DropTarget | null {
  const image = imageOf(hit);
  if (located(image)) return { kind: "replace", image };
  if (!hit) return null;
  if (isFlow(hit)) return { kind: "insert", place: placeInside(hit as HTMLElement, y, middle) };
  for (let node: Element = hit; node.parentElement; node = node.parentElement) {
    if (isFlow(node.parentElement) && located(node)) return { kind: "insert", place: { target: node, position: y < middle(node) ? "before" : "after" } };
  }
  return null;
}

export function placeFor(selected: Element | null): Place | null {
  if (!selected) return null;
  if (isFlow(selected)) return { target: selected as HTMLElement, position: "append" };
  for (let node: Element = selected; node.parentElement; node = node.parentElement) {
    if (isFlow(node.parentElement) && located(node)) return { target: node, position: "after" };
  }
  return null;
}

export function fallbackPlace(document: Document): Place | null {
  const flows = [...document.querySelectorAll("main [data-inner], main")].filter(isFlow);
  const last = flows.at(-1);
  return last ? { target: last as HTMLElement, position: "append" } : null;
}

export function srcFor(page: string, path: string): string {
  if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(path)) return path;
  const from = page.split("/").slice(0, -1);
  const to = path.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  return encodeURI([...from.slice(shared).map(() => ".."), ...to.slice(shared)].join("/"));
}

export function altFromName(name: string): string {
  return name
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

export function looksLikeUrl(text: string): boolean {
  const value = text.trim();
  return !/\s/.test(value) && /^(https?:\/\/[^/\s]+\.[^\s]+|www\.[^\s]+\.[^\s]+)/i.test(value);
}
