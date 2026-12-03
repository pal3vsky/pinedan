import type { DefaultTreeAdapterMap } from "parse5";
import { SourceError, editAttribute, locatedElements } from "./source.ts";

type Element = DefaultTreeAdapterMap["element"];
type Node = DefaultTreeAdapterMap["node"];

export type Position = "before" | "after" | "prepend" | "append";

export type Place = { target: number; position: Position };

type Splice = { start: number; end: number; text: string };

type Line = { text: string; shift: boolean };

type Spot = { at: number; indent: string; inline: boolean; prefix: string; suffix: string };

const fixedTags = new Set(["html", "head", "body"]);

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

export function removeElement(html: string, id: number): string {
  const element = movable(locatedElements(html), id);
  return splice(html, [{ ...cutRange(html, element), text: "" }]);
}

export function insertHtml(html: string, place: Place, snippet: string): string {
  const spot = insertion(html, locatedElements(html), place);
  return splice(html, [{ start: spot.at, end: spot.at, text: placeLines(spot, snippetLines(snippet, indentUnit(html))) }]);
}

export function duplicateElement(html: string, id: number): string {
  const element = movable(locatedElements(html), id);
  const { start, end } = rangeOf(element);
  const text = wholeLines(html, element) ? `\n${html.slice(lineStart(html, start), end)}` : html.slice(start, end);
  const at = wholeLines(html, element) ? lineEnd(html, end) : end;
  return splice(html, [{ start: at, end: at, text }]);
}

export function moveElement(html: string, id: number, place: Place): string {
  const elements = locatedElements(html);
  const element = movable(elements, id);
  const target = elementAt(elements, place.target);
  if (target === element || contains(element, target)) throw new SourceError("cannot move an element into itself");
  const cut = cutRange(html, element);
  const spot = insertion(html, elements, place, element);
  return splice(html, [
    { ...cut, text: "" },
    { start: spot.at, end: spot.at, text: placeLines(spot, sourceLines(html, element)) },
  ]);
}

export function wrapElements(html: string, ids: number[], openTag: string, closeTag: string): string {
  const elements = locatedElements(html);
  const wrapped = [...new Set(ids)].sort((a, b) => a - b).map((id) => movable(elements, id));
  if (wrapped.length === 0) throw new SourceError("nothing to wrap");
  assertSiblings(wrapped);
  const start = rangeOf(wrapped[0]!).start;
  const end = rangeOf(wrapped.at(-1)!).end;
  if (!startsLine(html, start) || !endsLine(html, end)) {
    return splice(html, [
      { start: end, end, text: closeTag },
      { start, end: start, text: openTag },
    ]);
  }
  const indent = indentAt(html, start);
  const step = nestStep(html, wrapped[0]!, indent);
  const from = lineStart(html, start);
  const to = lineEnd(html, end);
  const inner = html
    .slice(from, to)
    .split("\n")
    .map((line) => (line === "" ? line : step + line))
    .join("\n");
  return splice(html, [{ start: from, end: to, text: `${indent}${openTag}\n${inner}\n${indent}${closeTag}` }]);
}

export function unwrapElement(html: string, id: number): string {
  const element = movable(locatedElements(html), id);
  const location = element.sourceCodeLocation!;
  const open = location.startTag!;
  const close = location.endTag;
  if (!close) throw new SourceError(`cannot unwrap <${element.tagName}>`);
  const lineBased =
    startsLine(html, open.startOffset) && endsLine(html, open.endOffset) && startsLine(html, close.startOffset) && endsLine(html, close.endOffset);
  if (!lineBased) {
    return splice(html, [
      { start: close.startOffset, end: close.endOffset, text: "" },
      { start: open.startOffset, end: open.endOffset, text: "" },
    ]);
  }
  const inner = html.slice(lineEnd(html, open.endOffset) + 1, lineStart(html, close.startOffset));
  const firstLine = inner.split("\n").find((line) => line.trim() !== "") ?? "";
  const indent = indentAt(html, open.startOffset);
  const childIndent = /^[ \t]*/.exec(firstLine)![0];
  const step = childIndent.startsWith(indent) ? childIndent.slice(indent.length) : "";
  const lines = inner.split("\n").map((line) => (line.startsWith(step) ? line.slice(step.length) : line));
  const end = lineEnd(html, close.endOffset);
  const text = end < html.length ? lines.join("\n") : lines.join("\n").replace(/\n$/, "");
  return splice(html, [{ start: lineStart(html, open.startOffset), end: end < html.length ? end + 1 : end, text }]);
}

export function setStyleProperty(html: string, id: number, prop: string, value: string | null): string {
  const element = elementAt(locatedElements(html), id);
  const style = element.attrs.find((attr) => attr.name === "style")?.value ?? "";
  const parts = splitDeclarations(style);
  const index = parts.findIndex((part) => part.split(":")[0]!.trim() === prop);
  if (index === -1 && value === null) return html;
  if (index === -1) {
    const declaration = `${prop}: ${value}`;
    const next = style.trim() === "" ? declaration : parts.at(-1)!.trim() === "" ? `${style.trimEnd()} ${declaration}` : `${style}; ${declaration}`;
    return editAttribute(html, id, "style", next);
  }
  if (value === null) parts.splice(index, 1);
  else parts[index] = parts[index]!.replace(/(:\s*)[\s\S]*?(\s*)$/, (_, colon: string, space: string) => `${colon}${value}${space}`);
  const next = parts.join(";").replace(/^[\s;]+/, "");
  return editAttribute(html, id, "style", next.trim() === "" ? null : next);
}

function splitDeclarations(style: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let from = 0;
  for (let i = 0; i < style.length; i++) {
    const char = style[i]!;
    if (quote) quote = char === quote ? "" : quote;
    else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (char === ";" && depth === 0) {
      parts.push(style.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(style.slice(from));
  return parts;
}

function splice(html: string, splices: Splice[]): string {
  return splices
    .toSorted((a, b) => b.start - a.start || b.end - a.end)
    .reduce((out, { start, end, text }) => out.slice(0, start) + text + out.slice(end), html);
}

function elementAt(elements: Element[], id: number): Element {
  const element = elements[id];
  if (!element) throw new SourceError(`no element ${id}`);
  return element;
}

function movable(elements: Element[], id: number): Element {
  const element = elementAt(elements, id);
  if (fixedTags.has(element.tagName)) throw new SourceError(`cannot change <${element.tagName}>`);
  return element;
}

function rangeOf(element: Element): { start: number; end: number } {
  const location = element.sourceCodeLocation!;
  return { start: location.startOffset, end: location.endOffset };
}

function located(node: Node): node is Element {
  return "tagName" in node && !!node.sourceCodeLocation?.startTag;
}

function contains(ancestor: Element, node: Element): boolean {
  for (let parent = node.parentNode; parent; parent = "parentNode" in parent ? parent.parentNode : null) {
    if (parent === ancestor) return true;
  }
  return false;
}

function assertSiblings(elements: Element[]) {
  const parent = elements[0]!.parentNode!;
  if (elements.some((element) => element.parentNode !== parent)) throw new SourceError("elements are not siblings");
  const nodes = parent.childNodes;
  const chosen = new Set<Node>(elements);
  const between = nodes.slice(nodes.indexOf(elements[0]!), nodes.indexOf(elements.at(-1)!) + 1);
  if (between.some((node) => !chosen.has(node) && !(node.nodeName === "#text" && "value" in node && node.value.trim() === ""))) {
    throw new SourceError("elements are not contiguous");
  }
}

function lineStart(html: string, offset: number): number {
  return html.lastIndexOf("\n", offset - 1) + 1;
}

function lineEnd(html: string, offset: number): number {
  const at = html.indexOf("\n", offset);
  return at === -1 ? html.length : at;
}

function startsLine(html: string, offset: number): boolean {
  return /^[ \t\r]*$/.test(html.slice(lineStart(html, offset), offset));
}

function endsLine(html: string, offset: number): boolean {
  return /^[ \t\r]*$/.test(html.slice(offset, lineEnd(html, offset)));
}

function indentAt(html: string, offset: number): string {
  const from = lineStart(html, offset);
  return /^[ \t]*/.exec(html.slice(from, lineEnd(html, from)))![0];
}

function wholeLines(html: string, element: Element): boolean {
  const { start, end } = rangeOf(element);
  return startsLine(html, start) && endsLine(html, end);
}

function cutRange(html: string, element: Element): { start: number; end: number } {
  const { start, end } = rangeOf(element);
  if (!wholeLines(html, element)) return { start, end };
  return { start: lineStart(html, start), end: Math.min(lineEnd(html, end) + 1, html.length) };
}

function indentUnit(html: string): string {
  const indents = [...html.matchAll(/^([ \t]+)</gm)].map((match) => match[1]!);
  if (indents.some((indent) => indent.startsWith("\t"))) return "\t";
  return indents.length ? " ".repeat(Math.min(...indents.map((indent) => indent.length))) : "  ";
}

function nestStep(html: string, child: Element, childIndent: string): string {
  const parent = child.parentNode;
  if (!parent || !located(parent as Node)) return indentUnit(html);
  const parentIndent = indentAt(html, rangeOf(parent as Element).start);
  return childIndent.startsWith(parentIndent) ? childIndent.slice(parentIndent.length) : "";
}

function snippetLines(snippet: string, unit: string): Line[] {
  const lines = snippet.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd().split("\n");
  const leads = lines.map((line) => /^[ \t]*/.exec(line)![0].length);
  const filled = lines.map((line) => line.trim() !== "");
  const rest = leads.slice(1).filter((_, i) => filled[i + 1]);
  const base = leads[0] === 0 && rest.length ? Math.min(...rest) : Math.min(...leads.filter((_, i) => filled[i]));
  const steps = leads.map((lead) => lead - base).filter((step, i) => filled[i] && step > 0);
  const size = steps.length ? Math.min(...steps) : 1;
  return lines.map((line, i) => {
    if (!filled[i]) return { text: "", shift: false };
    const level = Math.floor(Math.max(leads[i]! - base, 0) / size);
    return { text: unit.repeat(level) + line.trimStart(), shift: true };
  });
}

function sourceLines(html: string, element: Element): Line[] {
  const { start, end } = rangeOf(element);
  const base = indentAt(html, start);
  return html
    .slice(start, end)
    .split("\n")
    .map((text, i) => {
      if (i === 0) return { text, shift: true };
      return text.startsWith(base) && text !== "" ? { text: text.slice(base.length), shift: true } : { text, shift: false };
    });
}

function placeLines(spot: Spot, lines: Line[]): string {
  const body = lines
    .map((line, i) => (line.shift && !(spot.inline && i === 0) ? spot.indent + line.text : line.text))
    .join("\n");
  return spot.prefix + body + spot.suffix;
}

function inlineAt(html: string, at: number): Spot {
  return { at, indent: indentAt(html, at), inline: true, prefix: "", suffix: "" };
}

function insertion(html: string, elements: Element[], place: Place, moving?: Element): Spot {
  const target = elementAt(elements, place.target);
  const { start, end } = rangeOf(target);
  if (place.position === "before" || place.position === "after") {
    if (fixedTags.has(target.tagName)) throw new SourceError(`cannot insert ${place.position} <${target.tagName}>`);
    if (!wholeLines(html, target)) return inlineAt(html, place.position === "before" ? start : end);
    const indent = indentAt(html, start);
    return place.position === "before"
      ? { at: lineStart(html, start), indent, inline: false, prefix: "", suffix: "\n" }
      : { at: lineEnd(html, end), indent, inline: false, prefix: "\n", suffix: "" };
  }
  const location = target.sourceCodeLocation!;
  if (voidTags.has(target.tagName)) throw new SourceError(`cannot insert into <${target.tagName}>`);
  const contentStart = location.startTag!.endOffset;
  const contentEnd = location.endTag?.startOffset ?? location.endOffset;
  if (contentStart === contentEnd && location.endTag && startsLine(html, start) && endsLine(html, end)) {
    const indent = indentAt(html, start);
    return { at: contentStart, indent: indent + indentUnit(html), inline: false, prefix: "\n", suffix: `\n${indent}` };
  }
  const children = target.childNodes.filter((node): node is Element => located(node) && node !== moving);
  const gap = (from: number, to: number) => {
    const text = moving ? cutOut(html, from, to, rangeOf(moving)) : html.slice(from, to);
    return text.trim() === "";
  };
  const childIndent = () => {
    const lined = children.find((child) => startsLine(html, rangeOf(child).start));
    return lined ? indentAt(html, rangeOf(lined).start) : indentAt(html, start) + indentUnit(html);
  };
  if (place.position === "prepend") {
    const first = children[0];
    if (first && gap(contentStart, rangeOf(first).start)) return insertion(html, elements, { target: elements.indexOf(first), position: "before" }, moving);
    if (!endsLine(html, contentStart)) return inlineAt(html, contentStart);
    const at = lineEnd(html, contentStart);
    return at === html.length
      ? { at, indent: childIndent(), inline: false, prefix: "\n", suffix: "" }
      : { at: at + 1, indent: childIndent(), inline: false, prefix: "", suffix: "\n" };
  }
  const last = children.at(-1);
  if (last && gap(rangeOf(last).end, contentEnd)) return insertion(html, elements, { target: elements.indexOf(last), position: "after" }, moving);
  if (!startsLine(html, contentEnd) || lineStart(html, contentEnd) <= contentStart) return inlineAt(html, contentEnd);
  return { at: lineStart(html, contentEnd), indent: childIndent(), inline: false, prefix: "", suffix: "\n" };
}

function cutOut(html: string, from: number, to: number, range: { start: number; end: number }): string {
  if (range.start < from || range.end > to) return html.slice(from, to);
  return html.slice(from, range.start) + html.slice(range.end, to);
}
