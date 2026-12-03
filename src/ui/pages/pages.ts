import { slugify } from "../../core/media.ts";
import { band, escapeHtml, page, text } from "../../kit/templates.ts";

export type Tab = { href: string; label: string };

export type Tabs = { tabs: Tab[]; pages: string[]; legacy: boolean; inconsistencies: { page: string; problem: string }[] };

export type Inbound = { page: string; href: string };

export function pageFileFor(label: string, taken: string[], folder = ""): string {
  const base = `${folder ? `${folder}/` : ""}${slugify(label, "page")}`;
  for (let index = 1; ; index++) {
    const name = `${base}${index > 1 ? `-${index}` : ""}.html`;
    if (!taken.includes(name)) return name;
  }
}

export function folderOf(page: string): string {
  return page.split("/").slice(0, -1).join("/");
}

export function pageFileName(input: string): string {
  const name = input.trim().replace(/^\/+/, "");
  return /\.html?$/i.test(name) ? name : `${name}.html`;
}

export function stripAnnotations(html: string): string {
  return html.replace(/ data-pd="\d+"(?: data-pd-hash="[^"]*")?/g, "");
}

export function retitle(title: string, label: string): string {
  const parts = title.split(/(\s+[-–—|:]\s+)/);
  return parts.length > 1 ? [...parts.slice(0, -1), label].join("") : label;
}

function outer(html: string, tag: string): string {
  return html.match(new RegExp(`<${tag}\\b[\\s\\S]*?</${tag}>`, "i"))?.[0] ?? "";
}

function hrefOf(html: string, pattern: RegExp): string | undefined {
  return html.match(pattern)?.[1];
}

export function starterMain(label: string): string {
  return band({ inner: [text(`<h1>${escapeHtml(label)}</h1><p>Start writing here.</p>`)] });
}

export function newPageHtml(reference: string | null, label: string): string {
  const main = starterMain(label);
  const title = reference?.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim();
  const named = title ? retitle(title, escapeHtml(label)) : escapeHtml(label);
  if (reference && !/<header\b[^>]*data-block="band"/.test(reference) && /<main\b[^>]*>[\s\S]*<\/main>/i.test(reference)) {
    return reference
      .replace(/<title([^>]*)>[\s\S]*?<\/title>/i, (_, attrs: string) => `<title${attrs}>${named}</title>`)
      .replace(/(<main\b[^>]*>)[\s\S]*<\/main>/i, (_, open: string) => `${open}\n${main}\n</main>`);
  }
  const html = reference ?? "";
  const cssHref = hrefOf(html, /<link[^>]*href="([^"]*site\.css)"/i) ?? "site.css";
  const jsHref = hrefOf(html, /<script[^>]*src="([^"]*site\.js)"/i) ?? "site.js";
  return page({ title: label, cssHref, jsHref, header: outer(html, "header"), main: [main], footer: outer(html, "footer") }).replace(
    `<title>${escapeHtml(label)}</title>`,
    `<title>${named}</title>`,
  );
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to > from ? to - 1 : to, next.length)), 0, item!);
  return next;
}
