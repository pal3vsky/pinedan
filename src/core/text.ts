import { decodeHTML } from "entities";

type Unit = { start: number; end: number; text: string };

const unitPattern = /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);?|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\s\S]/gi;

export function splitUnits(source: string): Unit[] {
  const units: Unit[] = [];
  for (const match of source.matchAll(unitPattern)) {
    const raw = match[0];
    const text = raw.startsWith("&") ? decodeHTML(raw) : raw;
    units.push({ start: match.index, end: match.index + raw.length, text });
  }
  return units;
}

export function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");
}

export function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

export type TextPatch = { start: number; end: number; insert: string };

export function diffText(source: string, next: string): TextPatch | null {
  const units = splitUnits(source);
  let head = 0;
  let headChars = 0;
  while (head < units.length && next.startsWith(units[head]!.text, headChars)) {
    headChars += units[head]!.text.length;
    head++;
  }
  let tail = units.length;
  let tailChars = 0;
  while (tail > head) {
    const text = units[tail - 1]!.text;
    const at = next.length - tailChars - text.length;
    if (at < headChars || !next.startsWith(text, at)) break;
    tailChars += text.length;
    tail--;
  }
  const middle = next.slice(headChars, next.length - tailChars);
  const start = head < units.length ? units[head]!.start : source.length;
  const end = tail > head ? units[tail - 1]!.end : start;
  if (start === end && middle === "") return null;
  return { start, end, insert: escapeText(middle) };
}
