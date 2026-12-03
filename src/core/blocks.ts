import type { DefaultTreeAdapterMap } from "parse5";
import { locatedElements } from "./source.ts";
import type { Position } from "./structure.ts";

type Element = DefaultTreeAdapterMap["element"];
type ParentNode = DefaultTreeAdapterMap["parentNode"];

export type BlockType = "band" | "inner" | "text" | "image" | "embed" | "grid" | "gallery" | "cell" | "tabs" | "spacer" | "divider";

export type NodeType = BlockType | "raw";

export type Block = {
  type: NodeType;
  label: string;
  icon: string;
  match: (element: Element) => boolean;
  allowedChildren: readonly NodeType[];
  canContain: (child: NodeType) => boolean;
};

export type BlockNode = {
  id: number;
  type: NodeType;
  tag: string;
  children: BlockNode[];
  range: { start: number; end: number };
};

const flow: NodeType[] = ["text", "image", "embed", "grid", "gallery", "spacer", "divider", "raw"];
const cellFlow: NodeType[] = ["text", "image", "embed", "gallery", "spacer", "divider", "raw"];
const rawChildren: NodeType[] = ["band", "text", "image", "embed", "tabs", "spacer", "divider", "raw"];

function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

function define(type: NodeType, label: string, icon: string, allowedChildren: NodeType[], match?: (element: Element) => boolean): Block {
  return {
    type,
    label,
    icon,
    match: match ?? ((element) => attribute(element, "data-block") === type),
    allowedChildren,
    canContain: (child) => allowedChildren.includes(child),
  };
}

export const blocks: Record<NodeType, Block> = {
  band: define("band", "Band", "rectangle-horizontal", ["inner"]),
  inner: define("inner", "Inner", "square-dashed", [...flow, "tabs"], (element) => attribute(element, "data-inner") !== undefined),
  text: define("text", "Text", "type", ["raw"]),
  image: define("image", "Image", "image", ["raw"]),
  embed: define("embed", "Embed", "code-xml", ["raw"]),
  grid: define("grid", "Grid", "layout-grid", ["cell"]),
  gallery: define("gallery", "Gallery", "images", ["image"]),
  cell: define("cell", "Cell", "square", cellFlow),
  tabs: define("tabs", "Tabs", "panel-top", ["raw"]),
  spacer: define("spacer", "Spacer", "move-vertical", []),
  divider: define("divider", "Divider", "minus", []),
  raw: define("raw", "HTML", "code", rawChildren, () => true),
};

export const maxCells = 9;

export function blockType(element: Element): NodeType {
  return Object.values(blocks).find((block) => block.match(element))!.type;
}

export function blockTree(html: string): BlockNode[] {
  const nodes = new Map<ParentNode, BlockNode>();
  const roots: BlockNode[] = [];
  locatedElements(html).forEach((element, id) => {
    const location = element.sourceCodeLocation!;
    const node: BlockNode = {
      id,
      type: blockType(element),
      tag: element.tagName,
      children: [],
      range: { start: location.startOffset, end: location.endOffset },
    };
    nodes.set(element, node);
    let parent: ParentNode | null = element.parentNode;
    while (parent && !nodes.has(parent)) parent = "parentNode" in parent ? parent.parentNode : null;
    (parent ? nodes.get(parent)!.children : roots).push(node);
  });
  return roots;
}

export function blockPath(tree: BlockNode[], id: number): BlockNode[] | null {
  for (const node of tree) {
    if (node.id === id) return [node];
    const below = blockPath(node.children, id);
    if (below) return [node, ...below];
  }
  return null;
}

export function validateInsert(tree: BlockNode[], target: number, position: Position, type: NodeType, ignore?: number): string | null {
  const path = blockPath(tree, target);
  if (!path) return `no element ${target}`;
  const parents = position === "before" || position === "after" ? path.slice(0, -1) : path;
  const parent = parents.at(-1);
  if (!parent) return "cannot insert outside the page";
  const others = parent.children.filter((child) => child.id !== ignore);
  if (!blocks[parent.type].canContain(type)) return `${blocks[type].label} cannot go inside ${blocks[parent.type].label}`;
  if (type === "cell" && others.filter((child) => child.type === "cell").length >= maxCells) return `a grid holds at most ${maxCells} cells`;
  if (type === "inner" && others.some((child) => child.type === "inner")) return "a band has exactly one inner wrapper";
  if (type === "tabs" && !parents.some((node) => node.tag === "header")) return "tabs only go in the header";
  return null;
}
