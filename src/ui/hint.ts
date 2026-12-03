import { signal } from "@preact/signals";
import { crumbLabel } from "./selection.ts";

export const hint = signal("");

const actions: Record<string, string> = {
  text: "click to edit the text",
  image: "click to select",
  embed: "click to select",
  grid: "click to select the grid",
  cell: "click to select the cell",
  band: "click to select the section",
  tabs: "click to select the tabs",
};

export function describeTarget(element: Element): string {
  const block = element.closest("[data-pd]");
  if (!block || block.tagName === "HTML" || block.tagName === "BODY") return "";
  const type = block.getAttribute("data-block");
  const textual = /^(P|H[1-6]|LI|A|SPAN|STRONG|EM|U|B|I)$/.test(element.tagName) || block.matches("p, h1, h2, h3, h4, h5, h6, li");
  return `${crumbLabel(block)}: ${(type && actions[type]) ?? (textual ? actions.text : "click to select")}`;
}

export function describeControl(element: Element): string {
  const control = element.closest("[data-help], [title], [aria-label]");
  return control?.getAttribute("data-help") ?? control?.getAttribute("title") ?? control?.getAttribute("aria-label") ?? "";
}
