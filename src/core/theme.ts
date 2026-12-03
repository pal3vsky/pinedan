import type { DefaultTreeAdapterMap } from "parse5";
import { kitHref } from "./adopt.ts";
import type { Site } from "./site.ts";
import { SourceError, locatedElements } from "./source.ts";

type Element = DefaultTreeAdapterMap["element"];

export type FontSource = "google" | "face" | "system";

export type ThemeFont = { family: string; source: FontSource; url?: string };

export type Theme = { tokens: Record<string, string>; fonts: ThemeFont[] };

type Span = { start: number; end: number };

type Item = { at: string | null; prelude: string; start: number; end: number; body: Span | null };

type Declaration = { name: string; value: string; start: number; end: number; valueStart: number; valueEnd: number; closed: boolean };

export const themeFile = "theme.css";

export const blankTheme = ":root {\n}\n";

const fontTokens = ["--font-body", "--font-heading"];

const genericFamilies = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded"]);

function closeQuote(css: string, from: number): number {
  const quote = css[from];
  for (let i = from + 1; i < css.length; i++) {
    if (css[i] === "\\") i++;
    else if (css[i] === quote || css[i] === "\n") return i;
  }
  return css.length;
}

function walk(css: string, from: number, to: number, stop: (char: string, depth: number) => boolean): number {
  let depth = 0;
  for (let i = from; i < to; i++) {
    const char = css[i]!;
    if (char === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? to : end + 1;
    } else if (char === '"' || char === "'") i = closeQuote(css, i);
    else if (char === "\\") i++;
    else if (stop(char, depth)) return i;
    else if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) depth--;
  }
  return to;
}

function skipBlank(css: string, from: number, to: number): number {
  let i = from;
  while (i < to) {
    if (/\s/.test(css[i]!)) i++;
    else if (css.startsWith("/*", i)) {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? to : end + 2;
    } else break;
  }
  return i;
}

function items(css: string): Item[] {
  const list: Item[] = [];
  let i = 0;
  while (i < css.length) {
    const start = skipBlank(css, i, css.length);
    if (start >= css.length) break;
    const stop = walk(css, start, css.length, (char, depth) => depth === 0 && ";{}".includes(char));
    const prelude = css.slice(start, stop).trim();
    const at = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? null;
    if (css[stop] === "{") {
      const close = walk(css, stop + 1, css.length, (char, depth) => depth === 0 && char === "}");
      list.push({ at, prelude, start, end: Math.min(close + 1, css.length), body: { start: stop + 1, end: close } });
      i = close + 1;
    } else {
      list.push({ at, prelude, start, end: Math.min(stop + 1, css.length), body: null });
      i = stop + 1;
    }
  }
  return list;
}

function declarations(css: string, body: Span): Declaration[] {
  const list: Declaration[] = [];
  let i = body.start;
  while (i < body.end) {
    const start = skipBlank(css, i, body.end);
    if (start >= body.end) break;
    const stop = walk(css, start, body.end, (char, depth) => depth === 0 && char === ";");
    const text = css.slice(start, stop);
    const colon = text.indexOf(":");
    if (colon > 0) {
      const valueStart = skipBlank(css, start + colon + 1, stop);
      const valueEnd = start + text.trimEnd().length;
      const closed = stop < body.end;
      list.push({ name: text.slice(0, colon).trim(), value: css.slice(valueStart, valueEnd), start, end: closed ? stop + 1 : valueEnd, valueStart, valueEnd, closed });
    }
    i = stop + 1;
  }
  return list;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?(\*\/|$)/g, "");
}

type Rule = Item & { body: Span };

export function scopeSelector(scope: string): string {
  return `[data-theme="${scope}"]`;
}

function preludeKey(prelude: string): string {
  return stripComments(prelude).replace(/\s+/g, "").replace(/'/g, '"');
}

function rulesFor(css: string, selector: string): Rule[] {
  return items(css).filter((item): item is Rule => item.body !== null && item.at === null && preludeKey(item.prelude) === preludeKey(selector));
}

function rootRules(css: string): Rule[] {
  return rulesFor(css, ":root");
}

function tokenRules(css: string, scope: string | null): Rule[] {
  if (scope === null) return rootRules(css);
  return rulesFor(css, scopeSelector(scope)).filter((rule) => !css.slice(rule.body.start, rule.body.end).includes("{"));
}

export function pageScope(html: string): string | null {
  const body = locatedElements(html).find((element) => element.tagName === "body");
  return (body && attribute(body, "data-theme")) || null;
}

function unquote(value: string): string {
  return value.trim().replace(/^(["'])(.*)\1$/, "$2");
}

export function firstFamily(value: string): string {
  const first = value.trim().match(/^("[^"]*"|'[^']*'|[^,]+)/)?.[1] ?? "";
  return unquote(first);
}

function importUrl(prelude: string): string | null {
  return /^@import\s+(?:url\(\s*(["']?)(.*?)\1\s*\)|(["'])(.*?)\3)/i.exec(prelude)?.slice(2).find((part, index) => index % 2 === 0 && part) ?? null;
}

function isGoogle(url: string): boolean {
  return /^(https?:)?\/\/fonts\.googleapis\.com\//i.test(url);
}

function familyEntries(part: string): string[] {
  return part.slice("family=".length).split("|");
}

function entryFamily(entry: string): string {
  return decodeURIComponent(entry.split(":")[0]!.replace(/\+/g, " ")).trim();
}

function googleFamilies(url: string): string[] {
  const query = url.split("?")[1] ?? "";
  return query.split("&").filter((part) => part.startsWith("family=")).flatMap(familyEntries).map(entryFamily);
}

function sameFamily(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function faceFamily(css: string, item: Item): ThemeFont | null {
  const found = declarations(css, item.body!);
  const family = found.find((declaration) => declaration.name.toLowerCase() === "font-family");
  if (!family) return null;
  const url = /url\(\s*(["']?)(.*?)\1\s*\)/.exec(found.find((declaration) => declaration.name.toLowerCase() === "src")?.value ?? "")?.[2];
  return { family: unquote(family.value), source: "face", ...(url ? { url } : {}) };
}

export function readTheme(css: string, scope: string | null = null): Theme {
  const tokens: Record<string, string> = {};
  for (const rule of [...rootRules(css), ...(scope === null ? [] : tokenRules(css, scope))])
    for (const declaration of declarations(css, rule.body)) if (declaration.name.startsWith("--")) tokens[declaration.name] = declaration.value;
  const fonts: ThemeFont[] = [];
  for (const item of items(css)) {
    const url = item.at === "import" ? importUrl(item.prelude) : null;
    if (url && isGoogle(url)) fonts.push(...googleFamilies(url).map((family) => ({ family, source: "google" as const, url })));
    const face = item.at === "font-face" && item.body ? faceFamily(css, item) : null;
    if (face) fonts.push(face);
  }
  for (const token of fontTokens) {
    const value = tokens[token];
    const family = value && !value.trim().startsWith("var(") ? firstFamily(value) : "";
    if (family && !fonts.some((font) => sameFamily(font.family, family))) fonts.push({ family, source: "system" });
  }
  return { tokens, fonts };
}

function splice(css: string, start: number, end: number, insert = ""): string {
  return css.slice(0, start) + insert + css.slice(end);
}

function lineStart(css: string, at: number): number {
  return css.lastIndexOf("\n", at - 1) + 1;
}

function lineEnd(css: string, at: number): number {
  const end = css.indexOf("\n", at);
  return end < 0 ? css.length : end;
}

function removeSpan(css: string, start: number, end: number): string {
  const from = lineStart(css, start);
  const to = lineEnd(css, end);
  if (!css.slice(from, start).trim() && !css.slice(end, to).trim()) {
    const rest = splice(css, from, Math.min(to + 1, css.length));
    return from === 0 ? rest.replace(/^\s*\n/, "") : rest;
  }
  let before = start;
  while (before > 0 && /[ \t]/.test(css[before - 1]!)) before--;
  return splice(css, before, end);
}

function checkValue(value: string) {
  let depth = 0;
  const stop = walk(value, 0, value.length, (char, at) => {
    depth = at + ("([".includes(char) ? 1 : ")]".includes(char) ? -1 : 0);
    return ";{}".includes(char) || depth < 0;
  });
  const loose = value.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, "");
  if (!value.trim() || stop < value.length || depth !== 0 || /\/\*|["'\n]/.test(loose)) throw new SourceError(`not a usable value: ${value}`);
}

function checkName(name: string) {
  if (!/^--[A-Za-z0-9_-]+$/.test(name)) throw new SourceError(`not a token name: ${name}`);
}

function indentOf(css: string, declaration: Declaration | undefined): string {
  if (!declaration) return "  ";
  const lead = css.slice(lineStart(css, declaration.start), declaration.start);
  return /^[ \t]*$/.test(lead) && lead ? lead : "  ";
}

function addDeclaration(css: string, body: Span, line: string): string {
  const found = declarations(css, body);
  const last = found.at(-1);
  const content = css.slice(body.start, body.end);
  if (!content.trim()) return splice(css, body.start, body.end, `\n  ${line}\n`);
  if (!last) {
    const end = body.start + content.trimEnd().length;
    return splice(css, end, end, `\n${indentOf(css, last)}${line}`);
  }
  const glue = last.closed ? "" : ";";
  const gap = content.includes("\n") ? `\n${indentOf(css, last)}` : " ";
  return splice(css, last.end, last.end, `${glue}${gap}${line}`);
}

export function setToken(css: string, name: string, value: string | null, scope: string | null = null): string {
  checkName(name);
  if (scope !== null) checkScope(scope);
  const next = value?.trim() ?? null;
  if (next !== null) checkValue(next);
  const rules = tokenRules(css, scope);
  const existing = rules.flatMap((rule) => declarations(css, rule.body)).filter((declaration) => declaration.name === name).at(-1);
  if (existing) {
    if (next === null) return removeSpan(css, existing.start, existing.end);
    return existing.value === next ? css : splice(css, existing.valueStart, existing.valueEnd, next);
  }
  if (next === null) return css;
  const line = `${name}: ${next};`;
  const rule = rules.at(-1);
  if (rule) return addDeclaration(css, rule.body, line);
  const base = css && !css.endsWith("\n") ? `${css}\n` : css;
  return `${base}${base ? "\n" : ""}${scope === null ? ":root" : scopeSelector(scope)} {\n  ${line}\n}\n`;
}

function checkScope(scope: string) {
  if (!/^[a-z\d][a-z\d-]*$/.test(scope)) throw new SourceError(`not a theme scope: ${scope}`);
}

export function setTokens(css: string, tokens: Record<string, string | null>, scope: string | null = null): string {
  return Object.entries(tokens).reduce((current, [name, value]) => setToken(current, name, value, scope), css);
}

function checkFamily(family: string) {
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(family.trim())) throw new SourceError(`not a font name: ${family}`);
}

export function googleParam(family: string, weights: number[] = []): string {
  const name = family.trim().replace(/\s+/g, "+");
  const sorted = [...new Set(weights)].sort((a, b) => a - b);
  return `family=${name}${sorted.length ? `:wght@${sorted.join(";")}` : ""}`;
}

export function googleUrl(family: string, weights: number[] = []): string {
  return `https://fonts.googleapis.com/css2?${googleParam(family, weights)}&display=swap`;
}

type GoogleImport = { item: Item; url: string; urlStart: number };

function googleImports(css: string): GoogleImport[] {
  return items(css).flatMap((item) => {
    const url = item.at === "import" ? importUrl(item.prelude) : null;
    return url && isGoogle(url) ? [{ item, url, urlStart: css.indexOf(url, item.start) }] : [];
  });
}

function rewriteFamily(url: string, family: string, entry: (old: string) => string | null): string {
  const [base, query = ""] = url.split(/\?(.*)/s) as [string, string?];
  const parts = query.split("&").flatMap((part) => {
    if (!part.startsWith("family=")) return [part];
    const entries = familyEntries(part).flatMap((old) => {
      if (!sameFamily(entryFamily(old), family)) return [old];
      const next = entry(old);
      return next === null ? [] : [next];
    });
    return entries.length ? [`family=${entries.join("|")}`] : [];
  });
  return `${base}?${parts.join("&")}`;
}

function importStatement(css: string, url: string): string {
  if (/^@charset/i.test(css)) {
    const end = css.indexOf(";") + 1;
    return splice(css, end, end, `\n@import url("${url}");`);
  }
  return `@import url("${url}");\n${css && !css.startsWith("\n") ? "\n" : ""}${css}`;
}

export function setGoogleFont(css: string, family: string, weights: number[] = [400, 700]): string {
  checkFamily(family);
  const axes = /:.*$/.exec(googleParam(family, weights))?.[0] ?? "";
  const owner = googleImports(css).find(({ url }) => googleFamilies(url).some((name) => sameFamily(name, family)));
  if (owner) {
    const next = rewriteFamily(owner.url, family, (old) => `${old.split(":")[0]}${axes}`);
    return splice(css, owner.urlStart, owner.urlStart + owner.url.length, next);
  }
  const last = items(css).filter((item) => item.at === "import").at(-1);
  if (last) return splice(css, last.end, last.end, `\n@import url("${googleUrl(family, weights)}");`);
  return importStatement(css, googleUrl(family, weights));
}

export function removeFont(css: string, family: string): string {
  let next = css;
  for (const owner of googleImports(css).reverse()) {
    if (!googleFamilies(owner.url).some((name) => sameFamily(name, family))) continue;
    const url = rewriteFamily(owner.url, family, () => null);
    next = googleFamilies(url).length ? splice(next, owner.urlStart, owner.urlStart + owner.url.length, url) : removeSpan(next, owner.item.start, owner.item.end);
  }
  for (const item of items(next).reverse())
    if (item.at === "font-face" && item.body && sameFamily(faceFamily(next, item)?.family ?? "", family)) next = removeSpan(next, item.start, item.end);
  return next;
}

export function pruneFonts(css: string): string {
  const imports = googleImports(css);
  const rest = imports.reduceRight((text, { item }) => splice(text, item.start, item.end), stripComments(css)).toLowerCase();
  const unused = [...new Set(imports.flatMap(({ url }) => googleFamilies(url)))].filter((family) => !rest.includes(family.toLowerCase()));
  return unused.reduce(removeFont, css);
}

export function fontValue(family: string, fallback = "sans-serif"): string {
  checkFamily(family);
  return genericFamilies.has(family.trim()) ? family.trim() : `"${family.trim()}", ${fallback}`;
}

function attribute(element: Element, name: string): string | undefined {
  return element.attrs.find((attr) => attr.name === name)?.value;
}

export function linkTheme(html: string, file: string): string {
  if (!/site\.css/.test(html)) return html;
  const links = locatedElements(html).filter((element) => element.tagName === "link" && (attribute(element, "rel") ?? "").split(/\s+/).includes("stylesheet"));
  const hrefs = links.map((link) => attribute(link, "href") ?? "");
  if (hrefs.some((href) => /(^|\/)theme\.css$/.test(href))) return html;
  const kit = links[hrefs.findIndex((href) => /(^|\/)site\.css$/.test(href))];
  if (!kit) return html;
  const end = kit.sourceCodeLocation!.endOffset;
  const tag = `<link rel="stylesheet" href="${kitHref(file, themeFile)}">`;
  const start = kit.sourceCodeLocation!.startOffset;
  const lead = html.slice(lineStart(html, start), start);
  const ownLine = /^[ \t]*$/.test(lead) && !html.slice(end, lineEnd(html, end)).trim();
  return splice(html, end, end, ownLine ? `\n${lead}${tag}` : tag);
}

export type ThemeEdit = { edit?: (css: string) => string; page?: string };

export async function ensureTheme(site: Site, { edit = (css) => css, page = themeFile }: ThemeEdit = {}): Promise<string[]> {
  const exists = await Bun.file(site.resolve(themeFile)).exists();
  const files: Record<string, string> = { [themeFile]: edit(exists ? await site.read(themeFile) : blankTheme) };
  for (const file of await site.pages()) {
    const html = await site.read(file);
    const linked = linkTheme(html, file);
    if (linked !== html) files[file] = linked;
  }
  return site.commit(page, files);
}
