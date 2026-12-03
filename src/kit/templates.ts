import { escapeAttribute } from "../core/text.ts";

export type Align = "left" | "center" | "right";

export type Tone = "muted";

export type BandOptions = {
  role?: "header" | "footer";
  layout?: "split";
  align?: Align;
  gutter?: "none";
  height?: number;
  background?: string;
  inner: string[];
};

export type ImageOptions = { src: string; alt: string; href?: string; caption?: string; align?: Align };

export type EmbedOptions = { url: string; src: string; title: string; ratio?: string };

export type LinkEmbedOptions = { url: string; label: string };

export type GridOptions = { cols: 1 | 2 | 3; cells: string[]; ratio?: string; columns?: string; stack?: "never" };

export type GalleryOptions = { cols?: 2 | 3 | 4; ratio?: string; images: string[] };

export type Tab = { href: string; label: string };

export type TabsOptions = { pages: Tab[]; current: string };

export type PagerOptions = { prev?: Tab; next?: Tab };

export type PageOptions = {
  title: string;
  cssHref: string;
  jsHref: string;
  themeHref?: string;
  iconHref?: string;
  description?: string;
  header: string;
  main: string[];
  footer?: string;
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

export function band({ role, layout, align, gutter, height, background, inner }: BandOptions): string {
  const tag = role ?? "section";
  const style = styleOf([
    ["--band-h", height === undefined ? undefined : `${height}px`],
    ["--band-bg", background],
  ]);
  const open = `<${tag}${attributes([["data-block", "band"], ["data-role", role], ["data-layout", layout], ["data-align", align], ["data-gutter", gutter], ["style", style]])}>`;
  return container(open, `</${tag}>`, [container("<div data-inner>", "</div>", inner)]);
}

export function text(html: string, align?: Align, tone?: Tone): string {
  return `<div${attributes([["data-block", "text"], ["data-align", align], ["data-tone", tone]])}>${html}</div>`;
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

export function grid({ cols, cells, ratio, columns, stack }: GridOptions): string {
  const style = styleOf([
    ["--cell-ratio", ratio],
    ["--columns", columns],
  ]);
  return container(
    `<div${attributes([["data-block", "grid"], ["data-cols", `${cols}`], ["data-stack", stack], ["style", style]])}>`,
    "</div>",
    cells,
  );
}

export function gallery({ cols = 3, ratio, images }: GalleryOptions): string {
  const style = styleOf([["--cell-ratio", ratio]]);
  return container(`<div${attributes([["data-block", "gallery"], ["data-cols", `${cols}`], ["style", style]])}>`, "</div>", images);
}

export function pager({ prev, next }: PagerOptions): string {
  const link = (tab: Tab | undefined, label: string) =>
    tab === undefined ? [] : [text(`<p><a${attributes([["href", tab.href]])}>${label}</a></p>`)];
  return grid({
    cols: 2,
    stack: "never",
    cells: [
      cell(link(prev, `← ${escapeHtml(prev?.label ?? "")}`)),
      cell(link(next, `${escapeHtml(next?.label ?? "")} →`), "right"),
    ],
  });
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

export function page({ title, cssHref, jsHref, themeHref, iconHref, description, header, main, footer }: PageOptions): string {
  return [
    "<!doctype html>",
    `<html lang="en">`,
    "<head>",
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>${escapeHtml(title)}</title>`,
    ...(description === undefined ? [] : [`<meta name="description"${attributes([["content", description]])}>`]),
    ...(iconHref === undefined ? [] : [`<link rel="icon"${attributes([["href", iconHref]])} type="image/svg+xml">`]),
    `<link rel="stylesheet"${attributes([["href", cssHref]])}>`,
    ...(themeHref === undefined ? [] : [`<link rel="stylesheet"${attributes([["href", themeHref]])}>`]),
    `<script${attributes([["src", jsHref]])} defer></script>`,
    "</head>",
    "<body>",
    header,
    ["<main>", ...main, "</main>"].join("\n"),
    ...(footer === undefined ? [] : [footer]),
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

export const siteCssPath = `${import.meta.dir}/site.css`;

export const siteJsPath = `${import.meta.dir}/site.js`;

export const kitFiles = ["site.css", "site.js"] as const;

export type BlankSite = Record<"index.html" | "site.css" | "site.js" | "theme.css" | "favicon.svg", string>;

export function themeCss(): string {
  return [
    ":root {",
    `  --font-body: system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;`,
    "  --font-heading: var(--font-body);",
    "  --color-text: #161616;",
    "  --color-muted: #6b6b6b;",
    "  --color-line: #e4e4e4;",
    "  --color-bg: #fff;",
    "  --color-accent: #1a56db;",
    "  --max-width: 1100px;",
    "  --measure: 40rem;",
    "}",
    "",
  ].join("\n");
}

export function favicon(name: string): string {
  const letter = escapeHtml([...name.trim()][0]?.toUpperCase() ?? "S");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">`,
    `<rect width="32" height="32" rx="6" fill="#161616"/>`,
    `<text x="16" y="22" font-family="system-ui, sans-serif" font-size="18" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text>`,
    "</svg>",
    "",
  ].join("\n");
}

export async function kitSource(file: (typeof kitFiles)[number]): Promise<string> {
  return Bun.file(file === "site.css" ? siteCssPath : siteJsPath).text();
}

export async function blankSite(name = "My site"): Promise<BlankSite> {
  const home = { href: "./", label: "home" };
  const header = band({
    role: "header",
    layout: "split",
    height: 120,
    inner: [text(`<p><a href="./">${escapeHtml(name)}</a></p>`), tabs({ pages: [home], current: home.href })],
  });
  const main = [band({ inner: [text("<h1>Welcome</h1><p>Start writing here.</p>")] })];
  const footer = band({ role: "footer", inner: [text(`<p>${escapeHtml(name)}</p>`)] });
  return {
    "index.html": page({ title: name, cssHref: "site.css", jsHref: "site.js", themeHref: "theme.css", iconHref: "favicon.svg", header, main, footer }),
    "site.css": await kitSource("site.css"),
    "site.js": await kitSource("site.js"),
    "theme.css": themeCss(),
    "favicon.svg": favicon(name),
  };
}
