import { posix } from "node:path";
import MagicString from "magic-string";
import type { DefaultTreeAdapterMap } from "parse5";
import { blockType, type NodeType } from "./blocks.ts";
import { matchProvider } from "./embeds.ts";
import { SourceError, locatedElements, spliceAttribute } from "./source.ts";
import { resolveLink } from "./tabs.ts";

type Element = DefaultTreeAdapterMap["element"];
type Node = DefaultTreeAdapterMap["node"];

export type StepKind = "assets" | "header" | "columns" | "band" | "loose" | "unwrap" | "pager" | "gallery" | "embed" | "image" | "text" | "tabs" | "look" | "legacy-css";

export type AdoptStep = { kind: StepKind; description: string; before: string; after: string };

export type Adoption = { html: string; steps: AdoptStep[] };

export type AdoptOptions = { file?: string; steps?: readonly StepKind[] };

type Converter = {
  kind: StepKind;
  detect: (element: Element, file: string) => boolean;
  convert: (html: string, id: number, file: string) => string;
  describe: (element: Element) => string;
};

export const stepKinds: readonly StepKind[] = ["assets", "header", "columns", "band", "loose", "unwrap", "pager", "gallery", "embed", "image", "text", "tabs", "look", "legacy-css"];

export const defaultSteps: readonly StepKind[] = stepKinds.filter((kind) => kind !== "look" && kind !== "legacy-css");

const textTags = new Set(["p", "h1", "h2", "h3"]);
const inlineTags = new Set(["a", "span", "strong", "em", "b", "i", "u", "small"]);
const bandTags = new Set(["section", "article", "header", "footer"]);
const looseSkip = new Set([...bandTags, "hr", "script", "style", "template", "noscript"]);
const maxCells = 9;
const mutedClasses = new Set(["meta", "quiet", "muted"]);
const genericSheets = new Set(["style", "styles", "main", "site", "theme", "index", "global"]);
const legacyColumns: Record<string, string> = { wide: "3fr 2fr", third: "34fr 66fr", about: "1fr 2fr" };

export function adoptPage(html: string, { file = "index.html", steps = defaultSteps }: AdoptOptions = {}): Adoption {
  const kinds = new Set(steps);
  const result: AdoptStep[] = [];
  let current = html;
  const record = (kind: StepKind, description: string, next: string) => {
    if (next === current) return;
    result.push({ kind, description, ...changedLines(current, next) });
    current = next;
  };
  if (kinds.has("assets") && !hasKitAssets(current) && !isRedirect(current)) record("assets", "link the kit's site.css and site.js", addKitAssets(current, file));
  const active = converters.filter((converter) => kinds.has(converter.kind));
  for (let found = nextMatch(current, file, active); found; found = nextMatch(current, file, active)) {
    const next = found.converter.convert(current, found.id, file);
    if (next === current) throw new SourceError(`adopting ${found.converter.describe(found.element)} changed nothing`);
    record(found.converter.kind, found.converter.describe(found.element), next);
  }
  const look = kinds.has("look") ? pageLook(current, file) : null;
  if (look) record("look", `mark the page's look as "${look}"`, markLook(current, look));
  if (kinds.has("legacy-css")) record("legacy-css", "drop the page's own stylesheets", dropLegacyCss(current));
  return { html: current, steps: result };
}

export function adoptPlan(html: string, options: AdoptOptions = {}): AdoptStep[] {
  return adoptPage(html, options).steps;
}

function nextMatch(html: string, file: string, active: Converter[]): { converter: Converter; id: number; element: Element } | null {
  const elements = locatedElements(html);
  for (const [id, element] of elements.entries()) {
    const converter = active.find((each) => each.detect(element, file));
    if (converter) return { converter, id, element };
  }
  return null;
}

export function changedLines(before: string, after: string): { before: string; after: string } {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { before: a.slice(head, a.length - tail).join("\n"), after: b.slice(head, b.length - tail).join("\n") };
}

function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

function classes(element: Element): string[] {
  return (attribute(element, "class") ?? "").split(/\s+/).filter(Boolean);
}

function isElement(node: Node | DefaultTreeAdapterMap["parentNode"] | null): node is Element {
  return !!node && "tagName" in node;
}

function elementChildren(element: Element): Element[] {
  return element.childNodes.filter(isElement);
}

function parentOf(element: Element): Element | null {
  return isElement(element.parentNode) ? element.parentNode : null;
}

function isBlank(node: Node): boolean {
  return node.nodeName === "#text" && "value" in node && node.value.trim() === "";
}

function onlyElements(element: Element): boolean {
  return element.childNodes.every((node) => isElement(node) || isBlank(node));
}

function typeOf(element: Element | null): NodeType | null {
  return element ? blockType(element) : null;
}

function adopted(element: Element): boolean {
  return attribute(element, "data-block") !== undefined || attribute(element, "data-inner") !== undefined;
}

function inFlow(element: Element): boolean {
  const type = typeOf(parentOf(element));
  return !adopted(element) && (type === "inner" || type === "cell");
}

function inRaw(element: Element): boolean {
  return !adopted(element) && typeOf(parentOf(element)) === "raw" && parentOf(element)!.tagName !== "head";
}

function selector(element: Element): string {
  return [element.tagName, ...classes(element)].join(".");
}

function elementAt(html: string, id: number): Element {
  const element = locatedElements(html)[id];
  if (!element) throw new SourceError(`no element ${id}`);
  return element;
}

function range(element: Element): { start: number; end: number } {
  const location = element.sourceCodeLocation!;
  return { start: location.startOffset, end: location.endOffset };
}

function lineStart(html: string, offset: number): number {
  return html.lastIndexOf("\n", offset - 1) + 1;
}

function lineEnd(html: string, offset: number): number {
  const at = html.indexOf("\n", offset);
  return at === -1 ? html.length : at;
}

function startsLine(html: string, offset: number): boolean {
  return /^[ \t]*$/.test(html.slice(lineStart(html, offset), offset));
}

function endsLine(html: string, offset: number): boolean {
  return /^[ \t\r]*$/.test(html.slice(offset, lineEnd(html, offset)));
}

function indentAt(html: string, offset: number): string {
  return /^[ \t]*/.exec(html.slice(lineStart(html, offset)))![0];
}

function wrapRange(out: MagicString, html: string, first: Element, last: Element, opens: string[], closes: string[], lines = false) {
  const start = range(first).start;
  const end = range(last).end;
  const oneLine = !html.slice(start, end).includes("\n");
  if ((first === last && oneLine && !lines) || !startsLine(html, start) || !endsLine(html, end)) {
    out.appendLeft(start, opens.join(""));
    out.appendLeft(end, closes.join(""));
    return;
  }
  const indent = indentAt(html, start);
  out.appendLeft(lineStart(html, start), opens.map((open) => `${indent}${open}\n`).join(""));
  out.appendLeft(lineEnd(html, end), closes.map((close) => `\n${indent}${close}`).join(""));
}

function wrapContents(out: MagicString, html: string, element: Element, opens: string[], closes: string[]) {
  const location = element.sourceCodeLocation!;
  if (!location.endTag) throw new SourceError(`<${element.tagName}> has no closing tag`);
  const from = location.startTag!.endOffset;
  const to = location.endTag.startOffset;
  const first = elementChildren(element)[0];
  if (!first || !endsLine(html, from) || !startsLine(html, to) || lineStart(html, to) <= from) {
    out.appendLeft(from, opens.join(""));
    out.appendLeft(to, closes.join(""));
    return;
  }
  const indent = startsLine(html, range(first).start) ? indentAt(html, range(first).start) : indentAt(html, range(element).start);
  out.appendLeft(from, opens.map((open) => `\n${indent}${open}`).join(""));
  out.appendLeft(lineStart(html, to), closes.map((close) => `${indent}${close}\n`).join(""));
}

function removeTag(out: MagicString, html: string, start: number, end: number) {
  if (startsLine(html, start) && endsLine(html, end)) out.remove(lineStart(html, start), Math.min(lineEnd(html, end) + 1, html.length));
  else out.remove(start, end);
}

function edit(html: string, id: number, change: (out: MagicString, element: Element) => void): string {
  const out = new MagicString(html);
  change(out, elementAt(html, id));
  return out.toString();
}

function setAttributes(out: MagicString, html: string, element: Element, pairs: [string, string][]) {
  for (const [name, value] of pairs) spliceAttribute(out, html, element, name, value);
}

function siblingRun(element: Element, match: (element: Element) => boolean): Element[] {
  const siblings = parentOf(element)!.childNodes;
  const run: Element[] = [];
  for (const node of siblings.slice(siblings.indexOf(element))) {
    if (isElement(node) && match(node)) run.push(node);
    else if (!isBlank(node)) break;
  }
  return run;
}

function previousElement(element: Element): Element | null {
  const siblings = parentOf(element)!.childNodes;
  for (const node of siblings.slice(0, siblings.indexOf(element)).reverse()) {
    if (isElement(node)) return node;
    if (!isBlank(node)) return null;
  }
  return null;
}

function startsRun(element: Element, match: (element: Element) => boolean): boolean {
  if (!match(element)) return false;
  const previous = previousElement(element);
  return !previous || !match(previous);
}

export function kitHref(file: string, name: string): string {
  return posix.relative(posix.dirname(file), name);
}

function stylesheets(html: string): Element[] {
  return locatedElements(html).filter(
    (element) => element.tagName === "link" && (attribute(element, "rel") ?? "").split(/\s+/).includes("stylesheet") && parentOf(element)?.tagName === "head",
  );
}

function isKitCss(href: string): boolean {
  return /(^|\/)site\.css$/.test(href);
}

function hasKitAssets(html: string): boolean {
  return stylesheets(html).some((link) => isKitCss(attribute(link, "href") ?? ""));
}

function isRedirect(html: string): boolean {
  return locatedElements(html).some((element) => element.tagName === "meta" && attribute(element, "http-equiv")?.toLowerCase() === "refresh");
}

export function addKitAssets(html: string, file = "index.html"): string {
  if (hasKitAssets(html)) return html;
  const head = locatedElements(html).find((element) => element.tagName === "head");
  if (!head?.sourceCodeLocation?.endTag) throw new SourceError("page has no <head>");
  const lines = [`<link rel="stylesheet" href="${kitHref(file, "site.css")}">`, `<script src="${kitHref(file, "site.js")}" defer></script>`];
  const out = new MagicString(html);
  const last = stylesheets(html).at(-1);
  if (last) wrapAfter(out, html, last, lines);
  else {
    const close = head.sourceCodeLocation.endTag.startOffset;
    if (startsLine(html, close)) out.appendLeft(lineStart(html, close), lines.map((line) => `${line}\n`).join(""));
    else out.appendLeft(close, lines.join(""));
  }
  return out.toString();
}

function wrapAfter(out: MagicString, html: string, element: Element, lines: string[]) {
  const end = range(element).end;
  if (endsLine(html, end)) out.appendLeft(lineEnd(html, end), lines.map((line) => `\n${indentAt(html, end)}${line}`).join(""));
  else out.appendLeft(end, lines.join(""));
}

function isLegacySheet(href: string): boolean {
  return !isKitCss(href) && !/(^|\/)theme\.css$/.test(href) && !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(href);
}

export function lookOf(href: string): string | null {
  const parts = href.split(/[?#]/)[0]!.split("/").filter((part) => part && part !== "." && part !== "..");
  const stem = parts.at(-1)?.replace(/\.css$/i, "").toLowerCase() ?? "";
  const name = genericSheets.has(stem) ? (parts.at(-2)?.toLowerCase() ?? "") : stem;
  const look = name.replace(/[^a-z\d-]+/g, "-").replace(/^-+|-+$/g, "");
  return look || null;
}

export function pageLook(html: string, file = "index.html"): string | null {
  const body = locatedElements(html).find((element) => element.tagName === "body");
  if (!body || attribute(body, "data-theme") !== undefined || isRedirect(html)) return null;
  const legacy = stylesheets(html).map((link) => attribute(link, "href") ?? "").filter(isLegacySheet);
  return legacy.length ? lookOf(posix.join(posix.dirname(file), legacy.at(-1)!)) : null;
}

export function markLook(html: string, look: string): string {
  const body = locatedElements(html).find((element) => element.tagName === "body");
  if (!body?.sourceCodeLocation?.startTag) throw new SourceError("page has no <body>");
  const out = new MagicString(html);
  spliceAttribute(out, html, body, "data-theme", look);
  return out.toString();
}

export function dropLegacyCss(html: string): string {
  const out = new MagicString(html);
  for (const link of stylesheets(html)) {
    if (!isLegacySheet(attribute(link, "href") ?? "")) continue;
    const { start, end } = range(link);
    removeTag(out, html, start, end);
  }
  return out.toString();
}

function isSiteName(element: Element): boolean {
  return element.tagName === "a" && classes(element).includes("sitename");
}

function legacyTabs(nav: Element | null): { item: Element; link: Element }[] | null {
  if (!nav || nav.tagName !== "nav" || adopted(nav)) return null;
  const lists = elementChildren(nav);
  if (lists.length !== 1 || lists[0]!.tagName !== "ul") return null;
  const items = elementChildren(lists[0]!).map((item) => ({ item, link: elementChildren(item)[0]! }));
  const valid = items.every(({ item, link }) => item.tagName === "li" && elementChildren(item).length === 1 && link.tagName === "a");
  return valid && items.length ? items : null;
}

function nextElement(element: Element): Element | null {
  const siblings = parentOf(element)!.childNodes;
  return siblings.slice(siblings.indexOf(element) + 1).find(isElement) ?? null;
}

function isCurrentLink(link: Element, file: string): boolean {
  return attribute(link, "aria-current") === "page" || resolveLink(file, attribute(link, "href") ?? "")?.target === file;
}

function withAttribute(html: string, element: Element, name: string, value: string): string {
  const { start, end } = range(element);
  const out = new MagicString(html.slice(0, end));
  spliceAttribute(out, html, element, name, value);
  return out.toString().slice(start);
}

function openTag(html: string, element: Element, pairs: [string, string][]): string {
  const tag = element.sourceCodeLocation!.startTag!;
  const out = new MagicString(html.slice(0, tag.endOffset));
  setAttributes(out, html, element, pairs);
  return out.toString().slice(tag.startOffset);
}

export function convertClassicHeader(html: string, id: number, file = "index.html"): string {
  const header = elementAt(html, id);
  const nav = nextElement(header)!;
  const items = legacyTabs(nav);
  const name = elementChildren(header).find(isSiteName);
  if (!items || !name) throw new SourceError("not a classic header");
  const anyActive = items.some(({ item }) => classes(item).includes("active"));
  const links = items.map(({ item, link }) => {
    const current = anyActive ? classes(item).includes("active") : isCurrentLink(link, file);
    const source = html.slice(range(link).start, range(link).end);
    return current && attribute(link, "aria-current") === undefined ? withAttribute(html, link, "aria-current", "page") : source;
  });
  const indent = indentAt(html, range(header).start);
  const lines = [
    openTag(html, header, [["data-block", "band"], ["data-role", "header"], ["data-align", "center"]]),
    `  <div data-inner>`,
    `    <div data-block="text"><p>${html.slice(range(name).start, range(name).end)}</p></div>`,
    `    ${openTag(html, nav, [["data-block", "tabs"]])}`,
    ...links.map((link) => `      ${link}`),
    `    </nav>`,
    `  </div>`,
    `</header>`,
  ];
  const out = new MagicString(html);
  out.overwrite(range(header).start, range(nav).end, lines.map((line, index) => (index ? indent + line : line)).join("\n"));
  return out.toString();
}

function columnCount(element: Element): number | null {
  const kinds = classes(element);
  const count = elementChildren(element).length;
  if (element.tagName === "section" && kinds.includes("row") && elementChildren(element).every((child) => classes(child).includes("col"))) return count;
  if (element.tagName === "section" && kinds.includes("pair")) return 2;
  if (element.tagName === "section" && kinds.includes("single")) return 1;
  if (element.tagName === "article" && kinds.includes("about")) return 2;
  return null;
}

function isColumns(element: Element): boolean {
  if (!inRaw(element)) return false;
  const cols = columnCount(element);
  const count = elementChildren(element).length;
  return cols !== null && cols >= 1 && cols <= 3 && count >= 1 && count <= maxCells && onlyElements(element);
}

export function convertColumns(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    const cols = columnCount(element) ?? 1;
    const kept = attribute(element, "class");
    const classAttribute = element.sourceCodeLocation!.attrs!.class!;
    out.overwrite(classAttribute.startOffset, classAttribute.endOffset, `data-block="band"`);
    const columns = cols === 2 ? classes(element).map((name) => legacyColumns[name]).find(Boolean) : undefined;
    const grid = `<div${kept ? ` class="${kept}"` : ""} data-block="grid" data-cols="${Math.min(Math.max(cols, 1), 3)}"${columns ? ` style="--columns: ${columns}"` : ""}>`;
    wrapContents(out, html, element, ["<div data-inner>", grid], ["</div>", "</div>"]);
    for (const child of elementChildren(element)) {
      if (child.tagName === "div" || child.tagName === "figure") spliceAttribute(out, html, child, "data-block", "cell");
      else wrapRange(out, html, child, child, [`<div data-block="cell">`], ["</div>"]);
    }
  });
}

function bandRole(element: Element): string | undefined {
  if (parentOf(element)?.tagName !== "body") return undefined;
  return element.tagName === "header" || element.tagName === "footer" ? element.tagName : undefined;
}

function isBand(element: Element): boolean {
  return bandTags.has(element.tagName) && inRaw(element) && !!element.sourceCodeLocation?.endTag;
}

function isSplit(element: Element): boolean {
  return bandRole(element) !== undefined && elementChildren(element).length >= 2 && elementChildren(element).length <= 3;
}

export function convertBand(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    const role = bandRole(element);
    const pairs: [string, string][] = role ? [["data-block", "band"], ["data-role", role]] : [["data-block", "band"]];
    setAttributes(out, html, element, isSplit(element) ? [...pairs, ["data-layout", "split"]] : pairs);
    wrapContents(out, html, element, ["<div data-inner>"], ["</div>"]);
  });
}

function isLooseChild(element: Element): boolean {
  const parent = parentOf(element);
  return !adopted(element) && !looseSkip.has(element.tagName) && parent?.tagName === "main" && !adopted(parent) && parentOf(parent)?.tagName === "body";
}

function isLoose(element: Element): boolean {
  return startsRun(element, isLooseChild);
}

export function convertLoose(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    const run = siblingRun(element, isLooseChild);
    wrapRange(out, html, run[0]!, run.at(-1)!, [`<section data-block="band">`, "<div data-inner>"], ["</div>", "</section>"], true);
  });
}

function isUnwrappable(element: Element): boolean {
  return element.tagName === "div" && inFlow(element) && element.attrs.length === 1 && classes(element).some((name) => name === "media" || name === "stack");
}

export function unwrapContainer(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    const location = element.sourceCodeLocation!;
    removeTag(out, html, location.startTag!.startOffset, location.startTag!.endOffset);
    removeTag(out, html, location.endTag!.startOffset, location.endTag!.endOffset);
  });
}

function isLinkedImage(element: Element): boolean {
  const kids = elementChildren(element);
  return element.tagName === "a" && kids.length === 1 && kids[0]!.tagName === "img" && onlyElements(element);
}

function isPicture(element: Element): boolean {
  return element.tagName === "img" || isLinkedImage(element);
}

function isGallery(element: Element): boolean {
  const kids = elementChildren(element);
  return element.tagName === "div" && inFlow(element) && kids.length >= 2 && onlyElements(element) && kids.every(isPicture);
}

export function convertGallery(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    const declared = classes(element).map((name) => /^cols-(\d)$/.exec(name)?.[1]).find(Boolean);
    const cols = Math.min(Math.max(Number(declared ?? 3), 2), 4);
    const ratio = classes(element).some((name) => name === "gallery" || name === "grid");
    setAttributes(out, html, element, [["data-block", "gallery"], ["data-cols", `${cols}`], ...(ratio ? [["style", "--cell-ratio: 4/3"] as [string, string]] : [])]);
    for (const child of elementChildren(element)) wrapRange(out, html, child, child, [`<figure data-block="image">`], ["</figure>"]);
  });
}

function embedOf(src: string | undefined): { url: string; ratio: string } | null {
  if (!src) return null;
  try {
    const { embed } = matchProvider(src);
    if (!embed) return null;
    return { url: pageUrl(embed.provider, new URL(embed.src)) ?? embed.url, ratio: embed.ratio };
  } catch {
    return null;
  }
}

function pageUrl(provider: string, src: URL): string | null {
  const id = src.pathname.split("/").filter(Boolean).at(-1);
  if (provider === "youtube") {
    const start = src.searchParams.get("start");
    return `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ""}`;
  }
  if (provider === "vimeo") return `https://vimeo.com/${id}`;
  return null;
}

function isEmbedFrame(element: Element): boolean {
  return element.tagName === "iframe" && embedOf(attribute(element, "src")) !== null;
}

function isEmbed(element: Element): boolean {
  if (!inFlow(element)) return false;
  if (isEmbedFrame(element)) return true;
  const kids = elementChildren(element);
  return element.tagName === "div" && kids.length === 1 && isEmbedFrame(kids[0]!) && onlyElements(element) && attribute(element, "style") === undefined;
}

export function convertEmbed(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    const frame = element.tagName === "iframe" ? element : elementChildren(element)[0]!;
    const { url, ratio } = embedOf(attribute(frame, "src"))!;
    const pairs: [string, string][] = [["data-block", "embed"], ["data-src", url], ["style", `--ratio: ${ratio}`]];
    if (frame !== element) return setAttributes(out, html, element, pairs);
    const open = `<div${pairs.map(([name, value]) => ` ${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`).join("")}>`;
    wrapRange(out, html, element, element, [open], ["</div>"]);
  });
}

function isFigureImage(element: Element): boolean {
  if (element.tagName !== "figure") return false;
  const kids = elementChildren(element);
  const media = kids.filter((kid) => kid.tagName !== "figcaption");
  const captions = kids.filter((kid) => kid.tagName === "figcaption");
  return media.length === 1 && isPicture(media[0]!) && captions.length <= 1 && onlyElements(element);
}

function isImage(element: Element): boolean {
  return inFlow(element) && (isPicture(element) || isFigureImage(element));
}

export function convertImage(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    if (element.tagName === "figure") spliceAttribute(out, html, element, "data-block", "image");
    else wrapRange(out, html, element, element, [`<figure data-block="image">`], ["</figure>"]);
  });
}

function isTextTag(element: Element): boolean {
  return textTags.has(element.tagName) && inFlow(element);
}

function isMuted(element: Element): boolean {
  return classes(element).some((name) => mutedClasses.has(name));
}

function sameTone(element: Element): (other: Element) => boolean {
  return (other) => isTextTag(other) && isMuted(other) === isMuted(element);
}

function startsTextRun(element: Element): boolean {
  if (!isTextTag(element)) return false;
  const previous = previousElement(element);
  return !previous || !sameTone(element)(previous);
}

function isTextBox(element: Element): boolean {
  const kids = elementChildren(element);
  return element.tagName === "div" && inFlow(element) && kids.length > 0 && onlyElements(element) && kids.every((kid) => textTags.has(kid.tagName));
}

function isInline(element: Element): boolean {
  return inlineTags.has(element.tagName) && inFlow(element);
}

function isText(element: Element): boolean {
  return startsTextRun(element) || isTextBox(element) || isInline(element);
}

export function convertText(html: string, id: number): string {
  return edit(html, id, (out, element) => {
    if (isTextBox(element)) return spliceAttribute(out, html, element, "data-block", "text");
    if (isInline(element)) return wrapRange(out, html, element, element, [`<div data-block="text">`, "<p>"], ["</p>", "</div>"]);
    const run = siblingRun(element, sameTone(element));
    const open = isMuted(element) ? `<div data-block="text" data-tone="muted">` : `<div data-block="text">`;
    wrapRange(out, html, run[0]!, run.at(-1)!, [open], ["</div>"]);
  });
}

function inHeaderBand(element: Element): boolean {
  for (let node = parentOf(element); node; node = parentOf(node)) {
    if (typeOf(node) === "band") return attribute(node, "data-role") === "header";
  }
  return false;
}

function isTabs(element: Element): boolean {
  const kids = elementChildren(element);
  return element.tagName === "nav" && inFlow(element) && inHeaderBand(element) && kids.length > 0 && kids.every((kid) => kid.tagName === "a");
}

export function convertTabs(html: string, id: number, file = "index.html"): string {
  return edit(html, id, (out, element) => {
    spliceAttribute(out, html, element, "data-block", "tabs");
    const current = elementChildren(element).find((link) => isCurrentLink(link, file));
    if (current && attribute(current, "aria-current") === undefined) spliceAttribute(out, html, current, "aria-current", "page");
  });
}

function isPlaceholder(element: Element): boolean {
  return element.tagName === "span" && element.attrs.length === 0 && textOf(element) === "";
}

function pagerLinks(element: Element): Element[] {
  return elementChildren(element).filter((kid) => kid.tagName === "a");
}

function isPager(element: Element): boolean {
  const kids = elementChildren(element);
  const links = pagerLinks(element);
  return (
    element.tagName === "nav" &&
    inFlow(element) &&
    !inHeaderBand(element) &&
    onlyElements(element) &&
    kids.length <= 2 &&
    links.length >= 1 &&
    kids.every((kid) => kid.tagName === "a" || isPlaceholder(kid)) &&
    links.some((link) => textOf(link).startsWith("←") || textOf(link).endsWith("→"))
  );
}

function textOf(node: Node): string {
  if (node.nodeName === "#text" && "value" in node) return node.value;
  return "childNodes" in node ? node.childNodes.map(textOf).join("").trim() : "";
}

export function convertPager(html: string, id: number): string {
  const element = elementAt(html, id);
  const links = pagerLinks(element);
  const source = (link: Element) => html.slice(range(link).start, range(link).end);
  const prev = links.find((link) => !textOf(link).endsWith("→"));
  const next = links.find((link) => link !== prev);
  const kept = attribute(element, "class");
  const cell = (link: Element | undefined, align: string) => [
    `  <div data-block="cell"${align}>`,
    ...(link ? [`    <div data-block="text" data-tone="muted"><p>${source(link)}</p></div>`] : []),
    `  </div>`,
  ];
  const lines = [
    `<div${kept ? ` class="${kept}"` : ""} data-block="grid" data-cols="2" data-stack="never">`,
    ...cell(prev, ""),
    ...cell(next, ` data-align="right"`),
    `</div>`,
  ];
  const indent = startsLine(html, range(element).start) ? indentAt(html, range(element).start) : "";
  const out = new MagicString(html);
  out.overwrite(range(element).start, range(element).end, lines.map((line, index) => (index ? indent + line : line)).join("\n"));
  return out.toString();
}

function isClassicHeader(element: Element): boolean {
  return element.tagName === "header" && inRaw(element) && parentOf(element)!.tagName === "body" && elementChildren(element).some(isSiteName) && legacyTabs(nextElement(element)) !== null;
}

const converters: Converter[] = [
  {
    kind: "header",
    detect: isClassicHeader,
    convert: convertClassicHeader,
    describe: () => "classic header and menu → header band with text and tabs",
  },
  {
    kind: "columns",
    detect: isColumns,
    convert: convertColumns,
    describe: (element) => `${selector(element)} → band with a ${columnCount(element)}-column grid`,
  },
  { kind: "band", detect: isBand, convert: convertBand, describe: (element) => `${selector(element)} → ${bandRole(element) ?? "band"}${bandRole(element) ? " band" : ""}` },
  { kind: "loose", detect: isLoose, convert: convertLoose, describe: (element) => `${selector(element)} → wrapped in a band` },
  { kind: "unwrap", detect: isUnwrappable, convert: unwrapContainer, describe: (element) => `${selector(element)} → unwrapped into the flow` },
  { kind: "pager", detect: isPager, convert: convertPager, describe: (element) => `${selector(element)} → pager grid` },
  { kind: "gallery", detect: isGallery, convert: convertGallery, describe: (element) => `${selector(element)} → gallery of ${elementChildren(element).length} images` },
  { kind: "embed", detect: isEmbed, convert: convertEmbed, describe: (element) => `${selector(element)} → embed` },
  { kind: "image", detect: isImage, convert: convertImage, describe: (element) => `${selector(element)} → image` },
  { kind: "text", detect: isText, convert: convertText, describe: (element) => `${selector(element)} → text` },
  { kind: "tabs", detect: isTabs, convert: convertTabs, describe: () => "nav → tabs" },
];
