import { band, cell, divider, grid, image, spacer, text } from "../../kit/templates.ts";
import type { Size } from "../layout/grid.ts";

export function relativeUrl(page: string, path: string): string {
  if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(path)) return path;
  const from = page.split("/").slice(0, -1);
  const to = path.replace(/^\//, "").split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  return [...from.slice(shared).map(() => ".."), ...to.slice(shared)].join("/");
}

export function altFrom(name: string): string {
  return name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
}

export const snippets = {
  text: () => text("<p>New text</p>"),
  spacer: () => spacer(48),
  divider: () => divider(),
  section: () => band({ inner: [text("<h2>New section</h2>")] }),
  grid: ({ cols, rows }: Size) => grid({ cols: cols as 1 | 2 | 3, cells: Array.from({ length: cols * rows }, () => cell([])) }),
  image: (src: string, alt: string) => image({ src, alt }),
};
