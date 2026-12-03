import type { LayoutOp } from "../../routes/layout.ts";
import type { Align } from "../../kit/templates.ts";
import { idOf, nodeType } from "../structure/model.ts";

export type Spacing = "s" | "m" | "l";

export const aligns: Align[] = ["left", "center", "right"];

export const spacings: { value: Spacing; label: string; title: string }[] = [
  { value: "s", label: "S", title: "Small" },
  { value: "m", label: "M", title: "Medium" },
  { value: "l", label: "L", title: "Large" },
];

const unalignable = new Set(["spacer", "divider", "inner"]);

export function canAlign(element: Element): boolean {
  return !unalignable.has(nodeType(element)) && !(nodeType(element) === "embed" && element.tagName === "DIV");
}

export function currentAlign(element: Element): Align | null {
  const value = nodeType(element) === "raw" ? (element as HTMLElement).style.textAlign : element.getAttribute("data-align");
  return aligns.includes(value as Align) ? (value as Align) : null;
}

export function alignOp(element: Element, align: Align): LayoutOp {
  const value = currentAlign(element) === align ? null : align;
  if (nodeType(element) === "raw") return { kind: "style", id: idOf(element), prop: "text-align", value };
  return { kind: "attribute", id: idOf(element), name: "data-align", value };
}

export function currentSpacing(element: Element): Spacing | null {
  const value = element.getAttribute("data-space");
  return spacings.some((each) => each.value === value) ? (value as Spacing) : null;
}

export function spacingOp(element: Element, spacing: Spacing): LayoutOp {
  return { kind: "attribute", id: idOf(element), name: "data-space", value: currentSpacing(element) === spacing ? null : spacing };
}
