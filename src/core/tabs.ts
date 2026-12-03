import { posix } from "node:path";
import MagicString from "magic-string";
import type { DefaultTreeAdapterMap } from "parse5";
import { SourceError, locatedElements, spliceAttribute, textNodes } from "./source.ts";

type Element = DefaultTreeAdapterMap["element"];

export type Tab = { href: string; label: string };

export type Inconsistency = { page: string; problem: "different tabs" | "wrong current" | "missing page" };

export type Tabs = { tabs: Tab[]; pages: string[]; legacy: boolean; inconsistencies: Inconsistency[] };

export type Link = { page: string; href: string };

export type TabsChange = { files: Record<string, string>; deleted: string[]; inbound: Link[] };

export type Files = Record<string, string>;

type Item = { element: Element; link: Element; tab: Tab };

type Nav = { element: Element; container: Element; legacy: boolean; items: Item[] };

export function resolveLink(page: string, url: string): { target: string; suffix: string } | null {
  if (url === "" || url.startsWith("#") || url.startsWith("/")) return null;
  const base = new URL(`http://site/${page}`);
  let resolved: URL;
  try {
    resolved = new URL(url, base);
  } catch {
    return null;
  }
  if (resolved.origin !== base.origin) return null;
  let target = decodeURIComponent(resolved.pathname).slice(1);
  if (target === "" || target.endsWith("/")) target += "index.html";
  return { target, suffix: resolved.search + resolved.hash };
}

export function linkTo(page: string, target: string): string {
  const index = posix.basename(target) === "index.html";
  const path = posix.relative(posix.dirname(page), index ? posix.dirname(target) : target);
  return encodeURI(index ? (path ? `${path}/` : "./") : path);
}

function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

function classes(element: Element): string[] {
  return (attribute(element, "class") ?? "").split(/\s+/).filter(Boolean);
}

function elementChildren(element: Element): Element[] {
  return element.childNodes.filter((node): node is Element => "tagName" in node);
}

function labelOf(link: Element): string {
  return textNodes(link)
    .map((node) => node.value)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeLabel(label: string): string {
  return label.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function toItem(element: Element, link: Element, base: string): Item {
  const href = attribute(link, "href") ?? "";
  return { element, link, tab: { href: resolveLink(base, href)?.target ?? href, label: labelOf(link) } };
}

function blockNav(element: Element, base: string): Nav {
  const items = elementChildren(element)
    .filter((child) => child.tagName === "a")
    .map((link) => toItem(link, link, base));
  return { element, container: element, legacy: false, items };
}

function legacyNav(element: Element, base: string): Nav | null {
  const lists = elementChildren(element);
  const list = lists[0];
  if (lists.length !== 1 || list!.tagName !== "ul") return null;
  const items: Item[] = [];
  for (const child of elementChildren(list!)) {
    const links = elementChildren(child);
    const link = links[0];
    if (child.tagName !== "li" || links.length !== 1 || link!.tagName !== "a") return null;
    const target = resolveLink(base, attribute(link!, "href") ?? "")?.target;
    if (!target?.endsWith(".html")) return null;
    items.push(toItem(child, link!, base));
  }
  return items.length ? { element, container: list!, legacy: true, items } : null;
}

function findNav(html: string, base: string): Nav | null {
  for (const element of locatedElements(html)) {
    if (element.tagName !== "nav") continue;
    const nav = attribute(element, "data-block") === "tabs" ? blockNav(element, base) : legacyNav(element, base);
    if (nav) return nav;
  }
  return null;
}

function isCurrent(nav: Nav, item: Item): boolean {
  return nav.legacy ? classes(item.element).includes("active") : attribute(item.link, "aria-current") === "page";
}

export function readTabs(files: Files): Tabs {
  const navs = Object.entries(files).flatMap(([page, html]) => {
    const nav = findNav(html, page);
    return nav ? [{ page, nav, key: JSON.stringify(nav.items.map((item) => item.tab)) }] : [];
  });
  const counts = new Map<string, number>();
  for (const { key } of navs) counts.set(key, (counts.get(key) ?? 0) + 1);
  const best = navs.reduce<string | null>((top, { key }) => (top === null || counts.get(key)! > counts.get(top)! ? key : top), null);
  const tabs: Tab[] = best ? JSON.parse(best) : [];
  const inconsistencies: Inconsistency[] = [];
  for (const { page, nav, key } of navs) {
    if (key !== best) inconsistencies.push({ page, problem: "different tabs" });
    else {
      const marked = nav.items.filter((item) => isCurrent(nav, item)).map((item) => item.tab.href);
      const expected = tabs.some((tab) => tab.href === page) ? [page] : [];
      if (marked.join() !== expected.join()) inconsistencies.push({ page, problem: "wrong current" });
    }
  }
  for (const tab of tabs) if (!(tab.href in files)) inconsistencies.push({ page: tab.href, problem: "missing page" });
  return { tabs, pages: navs.map(({ page }) => page), legacy: navs[0]?.nav.legacy ?? false, inconsistencies };
}

function renderItem(source: string, nav: Nav, item: Item, tab: Tab, page: string, keepHref: boolean): string {
  const out = new MagicString(source);
  const link = item.link.sourceCodeLocation!;
  if (!keepHref) spliceAttribute(out, source, item.link, "href", linkTo(page, tab.href));
  if (item.tab.label !== tab.label) {
    if (!link.endTag) throw new SourceError("tab link has no closing tag");
    out.overwrite(link.startTag!.endOffset, link.endTag.startOffset, escapeLabel(tab.label));
  }
  const current = tab.href === page;
  if (isCurrent(nav, item) !== current) {
    if (nav.legacy) {
      const next = current ? [...classes(item.element), "active"] : classes(item.element).filter((name) => name !== "active");
      spliceAttribute(out, source, item.element, "class", next.length ? next.join(" ") : null);
    } else spliceAttribute(out, source, item.link, "aria-current", current ? "page" : null);
  }
  const location = item.element.sourceCodeLocation!;
  return out.slice(location.startOffset, location.endOffset);
}

function blankItem(legacy: boolean): { source: string; nav: Nav; item: Item } {
  const source = legacy ? `<nav><ul><li><a href="index.html">tab</a></li></ul></nav>` : `<nav data-block="tabs"><a href="index.html">tab</a></nav>`;
  const nav = findNav(source, "")!;
  return { source, nav, item: nav.items[0]! };
}

export function syncPage(html: string, page: string, tabs: Tab[], base = page): string {
  const nav = findNav(html, base);
  if (!nav) return html;
  const container = nav.container.sourceCodeLocation!;
  if (!container.endTag) throw new SourceError("tab nav has no closing tag");
  const start = container.startTag!.endOffset;
  const end = container.endTag.startOffset;
  const template = nav.items.find((item) => !isCurrent(nav, item));
  const blank = template ? { source: html, nav, item: template } : blankItem(nav.legacy);
  const rendered = tabs.map((tab) => {
    const existing = nav.items.find((item) => item.tab.href === tab.href);
    return existing
      ? renderItem(html, nav, existing, tab, page, base === page)
      : renderItem(blank.source, blank.nav, blank.item, tab, page, false);
  });
  const spans = nav.items.map((item) => item.element.sourceCodeLocation!);
  const first = spans[0]?.startOffset ?? start;
  const prefix = html.slice(start, first);
  const suffix = html.slice(spans.at(-1)?.endOffset ?? start, end);
  const gaps = spans.slice(1).map((span, index) => html.slice(spans[index]!.endOffset, span.startOffset));
  const gap = gaps.at(-1) ?? prefix.match(/\s*$/)![0];
  const inner = prefix + rendered.map((text, index) => (index ? (gaps[index - 1] ?? gap) : "") + text).join("") + suffix;
  return html.slice(0, start) + inner + html.slice(end);
}

function syncAll(files: Files, tabs: Tab[]): Files {
  const changed: Files = {};
  for (const page of readTabs(files).pages) {
    const next = syncPage(files[page]!, page, tabs);
    if (next !== files[page]) changed[page] = next;
  }
  return changed;
}

function insertionPoint(html: string, legacy: boolean): number {
  const elements = locatedElements(html);
  const header = elements.find((element) => element.tagName === "header")?.sourceCodeLocation;
  if (header?.endTag) {
    const inner = legacy
      ? undefined
      : elements.find((element) => attribute(element, "data-inner") !== undefined && element.sourceCodeLocation!.startOffset > header.startOffset && element.sourceCodeLocation!.endOffset < header.endOffset);
    if (!inner) return header.endOffset;
    const last = elementChildren(inner).at(-1)?.sourceCodeLocation;
    return last ? last.endOffset : inner.sourceCodeLocation!.startTag!.endOffset;
  }
  const body = elements.find((element) => element.tagName === "body")?.sourceCodeLocation;
  return body ? body.startTag!.endOffset : 0;
}

function withNav(template: string, page: string, tabs: Tab[], files: Files, reference: string | undefined): string {
  if (findNav(template, page) || !reference) return syncPage(template, page, tabs);
  const source = files[reference]!;
  const nav = findNav(source, reference)!;
  const location = nav.element.sourceCodeLocation!;
  const indent = source.slice(source.lastIndexOf("\n", location.startOffset - 1) + 1, location.startOffset);
  const block = `\n${/^\s*$/.test(indent) ? indent : ""}${source.slice(location.startOffset, location.endOffset)}`;
  const at = insertionPoint(template, nav.legacy);
  return syncPage(template.slice(0, at) + block + template.slice(at), page, tabs, reference);
}

export function checkPage(href: string): void {
  if (!href.endsWith(".html") || href.startsWith("/") || href.split("/").some((part) => part === ".." || part === "." || part === "")) {
    throw new SourceError(`not a page path: ${href}`);
  }
}

function requireTab(tabs: Tab[], href: string): void {
  if (!tabs.some((tab) => tab.href === href)) throw new SourceError(`no tab: ${href}`);
}

function change(files: Files, deleted: string[] = [], inbound: Link[] = []): TabsChange {
  return { files, deleted, inbound };
}

export function addTab(files: Files, options: { label: string; href: string; template: string; at?: number }): TabsChange {
  const { label, href, template, at } = options;
  checkPage(href);
  const { tabs, pages } = readTabs(files);
  if (href in files || tabs.some((tab) => tab.href === href)) throw new SourceError(`already exists: ${href}`);
  const next = [...tabs];
  next.splice(at ?? tabs.length, 0, { href, label });
  const changed = syncAll(files, next);
  changed[href] = withNav(template, href, next, files, pages[0]);
  return change(changed);
}

export function renameTab(files: Files, href: string, label: string): TabsChange {
  const { tabs } = readTabs(files);
  requireTab(tabs, href);
  return change(syncAll(files, tabs.map((tab) => (tab.href === href ? { href, label } : tab))));
}

export function reorderTabs(files: Files, hrefs: string[]): TabsChange {
  const { tabs } = readTabs(files);
  const next = hrefs.map((href) => tabs.find((tab) => tab.href === href));
  if (next.length !== tabs.length || new Set(hrefs).size !== hrefs.length || next.some((tab) => !tab)) {
    throw new SourceError("order must list every tab once");
  }
  return change(syncAll(files, next as Tab[]));
}

export function syncTabs(files: Files): TabsChange {
  return change(syncAll(files, readTabs(files).tabs));
}

type Located = { element: Element; name: string; value: string };

export function linksIn(html: string): Located[] {
  return locatedElements(html).flatMap((element) =>
    ["href", "src"].flatMap((name) => {
      const value = attribute(element, name);
      return value === undefined ? [] : [{ element, name, value }];
    }),
  );
}

export function inboundTo(files: Files, href: string): Link[] {
  const inbound: Link[] = [];
  for (const [page, html] of Object.entries(files)) {
    if (page === href) continue;
    for (const { value } of linksIn(html)) if (resolveLink(page, value)?.target === href) inbound.push({ page, href: value });
  }
  return inbound;
}

export function removeTab(files: Files, href: string, options: { deleteFile?: boolean } = {}): TabsChange {
  const { tabs } = readTabs(files);
  requireTab(tabs, href);
  const changed = syncAll(files, tabs.filter((tab) => tab.href !== href));
  const inbound = inboundTo({ ...files, ...changed }, href);
  if (!options.deleteFile) return change(changed, [], inbound);
  delete changed[href];
  return change(changed, href in files ? [href] : [], inbound);
}

export function renamePage(files: Files, from: string, to: string): TabsChange {
  checkPage(to);
  if (!(from in files)) throw new SourceError(`missing: ${from}`);
  if (to in files) throw new SourceError(`already exists: ${to}`);
  const moved = posix.dirname(from) !== posix.dirname(to);
  const changed: Files = {};
  for (const [page, html] of Object.entries(files)) {
    const self = page === from;
    const out = new MagicString(html);
    for (const { element, name, value } of linksIn(html)) {
      const resolved = resolveLink(page, value);
      if (!resolved) continue;
      const target = resolved.target === from ? to : resolved.target;
      if (target === resolved.target && !(self && moved)) continue;
      spliceAttribute(out, html, element, name, linkTo(self ? to : page, target) + resolved.suffix);
    }
    const next = out.toString();
    if (self) changed[to] = next;
    else if (next !== html) changed[page] = next;
  }
  return change(changed, [from]);
}
