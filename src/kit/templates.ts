import { escapeAttribute } from "../core/text.ts";

export type Align = "left" | "center" | "right";

export type BandOptions = {
  role?: "header" | "footer";
  align?: Align;
  height?: number;
  background?: string;
  inner: string[];
};

export type ImageOptions = { src: string; alt: string; href?: string; caption?: string; align?: Align };

export type EmbedOptions = { url: string; src: string; title: string; ratio?: string };

export type LinkEmbedOptions = { url: string; label: string };

export type GridOptions = { cols: 1 | 2 | 3; cells: string[]; ratio?: string };

export type Tab = { href: string; label: string };

export type TabsOptions = { pages: Tab[]; current: string };

export type PageOptions = {
  title: string;
  cssHref: string;
  jsHref: string;
  header: string;
  main: string[];
  footer: string;
};

export const embedAllow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function indent(html: string, levels: number): string {
  const pad = "  ".repeat(levels);
  return html
    .split("\n")
    .map((line) => (line === "" ? line : pad + line))
    .join("\n");
}

function attributes(pairs: [string, string | true | undefined][]): string {
  return pairs
    .filter((pair): pair is [string, string | true] => pair[1] !== undefined)
    .map(([name, value]) => (value === true ? ` ${name}` : ` ${name}="${escapeAttribute(value)}"`))
    .join("");
}

function container(open: string, close: string, children: string[]): string {
  if (children.length === 0) return `${open}${close}`;
  return [open, ...children.map((child) => indent(child, 1)), close].join("\n");
}

function styleOf(properties: [string, string | undefined][]): string | undefined {
  const set = properties.filter((property): property is [string, string] => property[1] !== undefined);
  return set.length ? set.map(([name, value]) => `${name}: ${value}`).join("; ") : undefined;
}

export function band({ role, align, height, background, inner }: BandOptions): string {
  const tag = role ?? "section";
  const style = styleOf([
    ["--band-h", height === undefined ? undefined : `${height}px`],
    ["--band-bg", background],
  ]);
  const open = `<${tag}${attributes([["data-block", "band"], ["data-role", role], ["data-align", align], ["style", style]])}>`;
  return container(open, `</${tag}>`, [container("<div data-inner>", "</div>", inner)]);
}

export function text(html: string, align?: Align): string {
  return `<div${attributes([["data-block", "text"], ["data-align", align]])}>${html}</div>`;
}

export function image({ src, alt, href, caption, align }: ImageOptions): string {
  const img = `<img${attributes([["src", src], ["alt", alt], ["loading", "lazy"]])}>`;
  const media = href === undefined ? img : `<a${attributes([["href", href]])}>${img}</a>`;
  const figcaption = caption === undefined ? "" : `<figcaption>${escapeHtml(caption)}</figcaption>`;
  return `<figure${attributes([["data-block", "image"], ["data-align", align]])}>${media}${figcaption}</figure>`;
}

export function embed({ url, src, title, ratio = "16/9" }: EmbedOptions): string {
  const open = `<div${attributes([["data-block", "embed"], ["data-src", url], ["style", `--ratio: ${ratio}`]])}>`;
  const iframe = `<iframe${attributes([
    ["src", src],
    ["title", title],
    ["loading", "lazy"],
    ["allow", embedAllow],
    ["allowfullscreen", true],
  ])}></iframe>`;
  return container(open, "</div>", [iframe]);
}

export function linkEmbed({ url, label }: LinkEmbedOptions): string {
  return `<a${attributes([["data-block", "embed"], ["data-kind", "link"], ["href", url]])}>${escapeHtml(label)}</a>`;
}

export function grid({ cols, cells, ratio }: GridOptions): string {
  const style = ratio === undefined ? undefined : `--cell-ratio: ${ratio}`;
  return container(`<div${attributes([["data-block", "grid"], ["data-cols", `${cols}`], ["style", style]])}>`, "</div>", cells);
}

export function cell(inner: string[], align?: Align): string {
  return container(`<div${attributes([["data-block", "cell"], ["data-align", align]])}>`, "</div>", inner);
}

export function tabs({ pages, current }: TabsOptions): string {
  const links = pages.map(
    ({ href, label }) =>
      `<a${attributes([["href", href], ["aria-current", href === current ? "page" : undefined]])}>${escapeHtml(label)}</a>`,
  );
  return container(`<nav data-block="tabs">`, "</nav>", links);
}

export function spacer(size: number): string {
  return `<div data-block="spacer" style="--size: ${size}px"></div>`;
}

export function divider(): string {
  return `<hr data-block="divider">`;
}

export function page({ title, cssHref, jsHref, header, main, footer }: PageOptions): string {
  return [
    "<!doctype html>",
    `<html lang="en">`,
    "<head>",
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>${escapeHtml(title)}</title>`,
    `<link rel="stylesheet"${attributes([["href", cssHref]])}>`,
    `<script${attributes([["src", jsHref]])} defer></script>`,
    "</head>",
    "<body>",
    header,
    ["<main>", ...main, "</main>"].join("\n"),
    footer,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

export const siteCssPath = `${import.meta.dir}/site.css`;

export const siteJsPath = `${import.meta.dir}/site.js`;

export async function blankSite(name = "My site"): Promise<Record<"index.html" | "site.css" | "site.js", string>> {
  const home = { href: "./", label: "home" };
  const header = band({
    role: "header",
    height: 120,
    inner: [text(`<p><a href="./">${escapeHtml(name)}</a></p>`), tabs({ pages: [home], current: home.href })],
  });
  const main = [band({ inner: [text("<h1>Welcome</h1><p>Start writing here.</p>")] })];
  const footer = band({ role: "footer", inner: [text(`<p>${escapeHtml(name)}</p>`)] });
  return {
    "index.html": page({ title: name, cssHref: "site.css", jsHref: "site.js", header, main, footer }),
    "site.css": await Bun.file(siteCssPath).text(),
    "site.js": await Bun.file(siteJsPath).text(),
  };
}
