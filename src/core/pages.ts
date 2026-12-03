import MagicString from "magic-string";
import { SourceError, spliceAttribute } from "./source.ts";
import { checkPage, inboundTo, linkTo, linksIn, readTabs, resolveLink, syncPage, type Files, type TabsChange } from "./tabs.ts";

export type NewPage = { path: string; template: string; base?: string };

export function rebaseLinks(html: string, from: string, to: string): string {
  if (from === to) return html;
  const out = new MagicString(html);
  for (const { element, name, value } of linksIn(html)) {
    const resolved = resolveLink(from, value);
    if (resolved) spliceAttribute(out, html, element, name, linkTo(to, resolved.target) + resolved.suffix);
  }
  return out.toString();
}

export function addPage(files: Files, { path, template, base = path }: NewPage): TabsChange {
  checkPage(path);
  if (path in files) throw new SourceError(`already exists: ${path}`);
  const html = syncPage(rebaseLinks(template, base, path), path, readTabs(files).tabs);
  return { files: { [path]: html }, deleted: [], inbound: [] };
}

export function deletePage(files: Files, path: string): TabsChange {
  if (!(path in files)) throw new SourceError(`missing: ${path}`);
  if (readTabs(files).tabs.some((tab) => tab.href === path)) throw new SourceError("This page is a tab. Remove it from the tabs first.");
  return { files: {}, deleted: [path], inbound: inboundTo(files, path) };
}
