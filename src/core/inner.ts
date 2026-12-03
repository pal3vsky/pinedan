import { decodeHTML } from "entities";
import { SourceError, locatedElements } from "./source.ts";

type Token = { start: number; end: number; key: string; tag?: { name: string; close: boolean } };

type Range = { start: number; end: number };

const tokenPattern =
  /<!--[\s\S]*?-->|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>|&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);?|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S]/gi;
const tagPattern = /^<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>$/;
const attributePattern = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const voidTags = new Set(["br", "img", "hr", "wbr", "input", "meta", "link", "source"]);
const blockTags = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "div", "blockquote", "pre"]);
const whitespace = /^[ \t\n\r\f]+$/;

function attributeKey(name: string, value: string): string {
  const decoded = decodeHTML(value);
  return `${name.toLowerCase()}=${name.toLowerCase() === "style" ? decoded.replace(/\s+/g, "").replace(/;$/, "") : decoded}`;
}

function tagToken(raw: string, start: number): Token {
  const [, slash, name, rest] = raw.match(tagPattern)!;
  const lower = name!.toLowerCase();
  const attributes = [...rest!.matchAll(attributePattern)]
    .map((match) => attributeKey(match[1]!, match[2] ?? match[3] ?? match[4] ?? ""))
    .sort();
  return { start, end: start + raw.length, key: `<${slash}${[lower, ...attributes].join(" ")}>`, tag: { name: lower, close: slash === "/" } };
}

export function tokenize(html: string): Token[] {
  return [...html.matchAll(tokenPattern)].map((match) => {
    const raw = match[0];
    const start = match.index;
    if (raw.startsWith("<!--")) return { start, end: start + raw.length, key: raw };
    if (raw.length > 2 && raw.startsWith("<") && tagPattern.test(raw)) return tagToken(raw, start);
    const text = raw.startsWith("&") ? decodeHTML(raw) : raw;
    return { start, end: start + raw.length, key: whitespace.test(text) ? " " : text };
  });
}

export function topBlocks(html: string): Range[] | null {
  const blocks: Range[] = [];
  let depth = 0;
  let open: { start: number; name: string } | null = null;
  for (const token of tokenize(html)) {
    if (depth === 0) {
      if (token.key === " " || token.key.startsWith("<!--")) continue;
      if (!token.tag || token.tag.close || !blockTags.has(token.tag.name)) return null;
      open = { start: token.start, name: token.tag.name };
      depth = 1;
      continue;
    }
    if (!token.tag || voidTags.has(token.tag.name)) continue;
    depth += token.tag.close ? -1 : 1;
    if (depth === 0) blocks.push({ start: open!.start, end: token.end });
  }
  return depth === 0 ? blocks : null;
}

export function spliceTokens(source: string, next: string): string {
  const before = tokenize(source);
  const after = tokenize(next);
  let head = 0;
  while (head < before.length && head < after.length && before[head]!.key === after[head]!.key) head++;
  let tail = 0;
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail]!.key === after[after.length - 1 - tail]!.key
  )
    tail++;
  const sourceStart = head < before.length ? before[head]!.start : source.length;
  const sourceEnd = tail > 0 ? before[before.length - tail]!.start : source.length;
  const nextStart = head < after.length ? after[head]!.start : next.length;
  const nextEnd = tail > 0 ? after[after.length - tail]!.start : next.length;
  return source.slice(0, sourceStart) + next.slice(nextStart, nextEnd) + source.slice(sourceEnd);
}

function separatorOf(source: string, blocks: Range[]): string {
  if (blocks.length > 1) return source.slice(blocks[0]!.end, blocks[1]!.start);
  return /\n/.test(source.slice(0, blocks[0]?.start ?? 0)) ? "\n" : "";
}

export function mergeInner(source: string, base: string, next: string): string {
  if (base === next) return source;
  const sourceBlocks = topBlocks(source);
  const baseBlocks = topBlocks(base);
  const nextBlocks = topBlocks(next);
  if (!sourceBlocks?.length || !baseBlocks || !nextBlocks || sourceBlocks.length !== baseBlocks.length) return spliceTokens(source, next);
  const baseTexts = baseBlocks.map((block) => base.slice(block.start, block.end));
  const nextTexts = nextBlocks.map((block) => next.slice(block.start, block.end));
  let head = 0;
  while (head < baseTexts.length && head < nextTexts.length && baseTexts[head] === nextTexts[head]) head++;
  let tail = 0;
  while (
    tail < baseTexts.length - head &&
    tail < nextTexts.length - head &&
    baseTexts[baseTexts.length - 1 - tail] === nextTexts[nextTexts.length - 1 - tail]
  )
    tail++;
  const separator = separatorOf(source, sourceBlocks);
  const removed = sourceBlocks.slice(head, sourceBlocks.length - tail);
  const inserted = nextTexts.slice(head, nextTexts.length - tail).join(separator);
  if (removed.length && inserted) {
    const start = removed[0]!.start;
    const end = removed.at(-1)!.end;
    return source.slice(0, start) + spliceTokens(source.slice(start, end), inserted) + source.slice(end);
  }
  if (removed.length) {
    const start = head > 0 ? sourceBlocks[head - 1]!.end : removed[0]!.start;
    const end = head > 0 || tail === 0 ? removed.at(-1)!.end : sourceBlocks[head + removed.length]!.start;
    return source.slice(0, start) + source.slice(end);
  }
  if (head > 0) {
    const at = sourceBlocks[head - 1]!.end;
    return source.slice(0, at) + separator + inserted + source.slice(at);
  }
  const at = sourceBlocks[0]!.start;
  return source.slice(0, at) + inserted + separator + source.slice(at);
}

export function innerRange(html: string, id: number): Range {
  const element = locatedElements(html)[id];
  if (!element) throw new SourceError(`no element ${id}`);
  const location = element.sourceCodeLocation!;
  if (!location.endTag) throw new SourceError("element has no end tag");
  return { start: location.startTag!.endOffset, end: location.endTag.startOffset };
}

export function innerOf(html: string, id: number): string {
  const { start, end } = innerRange(html, id);
  return html.slice(start, end);
}

export function replaceInner(html: string, id: number, nextInner: string, baseInner?: string): string {
  const { start, end } = innerRange(html, id);
  const source = html.slice(start, end);
  const merged = mergeInner(source, baseInner ?? source, nextInner);
  return merged === source ? html : html.slice(0, start) + merged + html.slice(end);
}
