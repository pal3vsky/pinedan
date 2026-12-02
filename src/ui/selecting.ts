export type TextPiece = { index: number; text: string; inside: string[] };

export type Selection = {
  element: HTMLElement;
  id: number;
  kind: "text" | "image" | "video" | "link";
  label: string;
  pieces: TextPiece[];
  texts: string[];
  links: { id: number; href: string; text: string }[];
  attributes: Record<string, string>;
  parentLink: { id: number; href: string } | null;
};

const style = `
[data-pd-hover]{outline:2px dashed #3b82f6!important;outline-offset:2px;cursor:pointer}
[data-pd-selected]{outline:2px solid #f59e0b!important;outline-offset:2px}
html[data-pd-mode="edit"] iframe{pointer-events:none}
`;

const labels: Record<string, string> = {
  H1: "Title",
  H2: "Heading",
  H3: "Heading",
  P: "Paragraph",
  LI: "List item",
  A: "Link",
  IMG: "Image",
  IFRAME: "Video",
  HEADER: "Header",
  FOOTER: "Footer",
  NAV: "Navigation",
};

function isElement(node: unknown): node is HTMLElement {
  return (node as Node | null)?.nodeType === 1;
}

function idOf(element: Element): number | null {
  const id = element.getAttribute("data-pd");
  return id === null ? null : Number(id);
}

function mediaAt(document: Document, x: number, y: number): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>("img[data-pd], iframe[data-pd], video[data-pd]")) {
    const rect = element.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return element;
  }
  return null;
}

function blockAt(target: EventTarget | null): HTMLElement | null {
  let element = isElement(target) ? target : null;
  while (element && element.tagName !== "BODY") {
    const view = element.ownerDocument.defaultView!;
    if (idOf(element) !== null && view.getComputedStyle(element).display !== "inline" && element.textContent?.trim()) return element;
    element = element.parentElement;
  }
  return null;
}

function textsOf(element: Element): Text[] {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

function insideTags(node: Node, root: Element): string[] {
  const tags: string[] = [];
  for (let parent = node.parentElement; parent && parent !== root; parent = parent.parentElement) tags.unshift(parent.tagName.toLowerCase());
  return tags;
}

export function describe(element: HTMLElement): Selection {
  const tag = element.tagName;
  const nodes = textsOf(element);
  const anchor = element.parentElement?.closest("a[data-pd]");
  return {
    element,
    id: idOf(element)!,
    kind: tag === "IMG" ? "image" : tag === "IFRAME" || tag === "VIDEO" ? "video" : tag === "A" ? "link" : "text",
    label: labels[tag] ?? tag.toLowerCase(),
    texts: nodes.map((node) => node.data),
    pieces: nodes
      .map((node, index) => ({ index, text: node.data, inside: insideTags(node, element) }))
      .filter((piece) => piece.text.trim()),
    links: [...(tag === "A" ? [element] : []), ...element.querySelectorAll<HTMLAnchorElement>("a[data-pd]")].map((link) => ({
      id: idOf(link)!,
      href: link.getAttribute("href") ?? "",
      text: link.textContent?.trim() ?? "",
    })),
    attributes: Object.fromEntries([...element.attributes].filter((a) => !a.name.startsWith("data-pd")).map((a) => [a.name, a.value])),
    parentLink: anchor ? { id: idOf(anchor)!, href: anchor.getAttribute("href") ?? "" } : null,
  };
}

export function setText(element: HTMLElement, index: number, text: string) {
  const node = textsOf(element)[index];
  if (node) node.data = text;
}

export type Selecting = { setEnabled: (enabled: boolean) => void; select: (element: HTMLElement | null) => void };

export function attachSelecting(document: Document, onSelect: (selection: Selection | null) => void): Selecting {
  const sheet = document.createElement("style");
  sheet.textContent = style;
  document.head.append(sheet);
  document.documentElement.dataset.pdMode = "edit";

  let enabled = true;
  let hovered: HTMLElement | null = null;
  let selected: HTMLElement | null = null;

  const pick = (event: MouseEvent) => mediaAt(document, event.clientX, event.clientY) ?? blockAt(event.target);

  const hover = (element: HTMLElement | null) => {
    hovered?.removeAttribute("data-pd-hover");
    hovered = element;
    if (element && element !== selected) element.setAttribute("data-pd-hover", "");
  };

  const select = (element: HTMLElement | null) => {
    selected?.removeAttribute("data-pd-selected");
    selected = element;
    element?.removeAttribute("data-pd-hover");
    element?.setAttribute("data-pd-selected", "");
    onSelect(element ? describe(element) : null);
  };

  document.addEventListener("mousemove", (event) => enabled && hover(pick(event)), true);
  document.addEventListener("mouseleave", () => hover(null), true);
  document.addEventListener(
    "click",
    (event) => {
      if (!enabled) return;
      event.preventDefault();
      event.stopPropagation();
      select(pick(event));
    },
    true,
  );

  return {
    setEnabled(next) {
      enabled = next;
      document.documentElement.dataset.pdMode = next ? "edit" : "browse";
      if (!next) {
        hover(null);
        select(null);
      }
    },
    select,
  };
}
