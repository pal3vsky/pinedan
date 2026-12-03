import MagicString from "magic-string";
import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import { diffText, escapeAttribute, splitUnits } from "./text.ts";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];
type TextNode = DefaultTreeAdapterMap["textNode"];

export const idAttribute = "data-pd";
export const hashAttribute = "data-pd-hash";

export class SourceError extends Error {}

export function hashSource(html: string): string {
  return Bun.hash(html).toString(36);
}

export function locatedElements(html: string): Element[] {
  const elements: Element[] = [];
  const visit = (node: Node) => {
    if ("tagName" in node && node.sourceCodeLocation?.startTag) elements.push(node);
    const children = "content" in node ? node.content.childNodes : "childNodes" in node ? node.childNodes : [];
    for (const child of children) visit(child);
  };
  visit(parse(html, { sourceCodeLocationInfo: true }));
  return elements;
}

export function annotate(html: string): string {
  const out = new MagicString(html);
  locatedElements(html).forEach((element, id) => {
    const tag = element.sourceCodeLocation!.startTag!;
    const extra = element.tagName === "html" ? ` ${hashAttribute}="${hashSource(html)}"` : "";
    out.appendLeft(tag.startOffset + 1 + element.tagName.length, ` ${idAttribute}="${id}"${extra}`);
  });
  return out.toString();
}

function elementById(html: string, id: number): Element {
  const element = locatedElements(html)[id];
  if (!element) throw new SourceError(`no element ${id}`);
  return element;
}

export function textNodes(element: Element): TextNode[] {
  const nodes: TextNode[] = [];
  const visit = (node: Node) => {
    if (node.nodeName === "#text") nodes.push(node as TextNode);
    else if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  element.childNodes.forEach(visit);
  return nodes;
}

export function editTexts(html: string, id: number, texts: string[]): string {
  const nodes = textNodes(elementById(html, id));
  if (nodes.length !== texts.length) throw new SourceError("structure changed");
  const out = new MagicString(html);
  nodes.forEach((node, index) => {
    const next = texts[index]!;
    if (next === node.value) return;
    const location = node.sourceCodeLocation;
    if (!location) throw new SourceError("text has no source");
    const source = html.slice(location.startOffset, location.endOffset);
    if (splitUnits(source).map((unit) => unit.text).join("") !== node.value) throw new SourceError("text spans markup");
    const patch = diffText(source, next);
    if (!patch) return;
    const start = location.startOffset + patch.start;
    const end = location.startOffset + patch.end;
    if (start === end) out.appendLeft(start, patch.insert);
    else out.overwrite(start, end, patch.insert);
  });
  return out.toString();
}

export function editAttribute(html: string, id: number, name: string, value: string | null): string {
  const out = new MagicString(html);
  spliceAttribute(out, html, elementById(html, id), name, value);
  return out.toString();
}

export function spliceAttribute(out: MagicString, html: string, element: Element, name: string, value: string | null): void {
  const tag = element.sourceCodeLocation!.startTag!;
  const existing = element.sourceCodeLocation!.attrs?.[name];
  if (existing) {
    if (value === null) {
      let start = existing.startOffset;
      while (start > tag.startOffset && /\s/.test(html[start - 1]!)) start--;
      out.remove(start, existing.endOffset);
    } else out.overwrite(existing.startOffset, existing.endOffset, `${name}="${escapeAttribute(value)}"`);
  } else if (value !== null) {
    let at = tag.endOffset - 1;
    if (html[at - 1] === "/") at--;
    while (/\s/.test(html[at - 1]!)) at--;
    out.appendLeft(at, ` ${name}="${escapeAttribute(value)}"`);
  }
}
