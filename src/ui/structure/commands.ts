import { registerCommand } from "../commands.ts";
import { aligns, spacings } from "../layout/align.ts";
import { maxSide } from "../layout/grid.ts";
import {
  alignBlock,
  duplicateBlock,
  gridOf,
  insertAt,
  moveBlock,
  removeBlock,
  setHeaderHeight,
  spaceBand,
  stepGrid,
  target,
} from "./actions.ts";
import { insertSlot, isKitPage, sectionSlot, slotLine } from "./model.ts";
import { frameDocument, say } from "./ops.ts";
import { snippets } from "./snippets.ts";
import { startPick } from "./pick.ts";
import { menu, picker } from "./state.ts";

export function anchor(document: Document, x: number, y: number) {
  const frame = document.defaultView?.frameElement as HTMLIFrameElement | null;
  if (!frame) return { x, y };
  const box = frame.getBoundingClientRect();
  const scale = frame.offsetWidth ? box.width / frame.offsetWidth : 1;
  return { x: box.left + x * scale, y: box.top + y * scale };
}

export function openInsert() {
  const document = frameDocument.peek();
  if (!document || !isKitPage(document)) return say("Insert works on block pages", true);
  const slot = insertSlot(document, target.peek());
  if (!slot) return say("Nothing can be inserted here", true);
  const line = slotLine(slot);
  menu.value = { slot, kind: "flow", ...anchor(document, line.left + line.width / 2, line.y), view: "list" };
}

export function insertSection() {
  const document = frameDocument.peek();
  if (!document || !isKitPage(document)) return say("Sections work on block pages", true);
  const slot = sectionSlot(document, target.peek());
  if (!slot) return say("This page has no main area", true);
  return insertAt(slot, snippets.section(), "section");
}

export function openGridPicker() {
  const grid = gridOf(target.peek());
  const document = frameDocument.peek();
  if (!grid || !document) return say("Select a grid first", true);
  const box = grid.getBoundingClientRect();
  picker.value = { grid, ...anchor(document, box.left, box.top) };
}

export function registerStructureCommands() {
  const section = "Block";
  registerCommand({ id: "structure.insert", title: "Insert…", section, keywords: ["add", "new", "block", "text", "image", "grid"], shortcut: "I", run: openInsert });
  registerCommand({ id: "structure.section", title: "Insert section", section, keywords: ["add", "band", "new"], run: insertSection });
  registerCommand({ id: "structure.delete", title: "Delete block", section, keywords: ["remove"], shortcut: "Del", run: () => removeBlock() });
  registerCommand({ id: "structure.duplicate", title: "Duplicate block", section, keywords: ["copy", "clone"], shortcut: "D", run: () => duplicateBlock() });
  registerCommand({ id: "structure.pick", title: "Move to…", section, keywords: ["move", "relocate", "cut", "image", "elsewhere"], shortcut: "M", run: () => startPick() });
  registerCommand({ id: "structure.up", title: "Move block up", section, keywords: ["reorder"], shortcut: "Alt+↑", run: () => moveBlock(-1) });
  registerCommand({ id: "structure.down", title: "Move block down", section, keywords: ["reorder"], shortcut: "Alt+↓", run: () => moveBlock(1) });
  for (const align of aligns)
    registerCommand({ id: `layout.align.${align}`, title: `Align ${align}`, section, keywords: ["alignment", "justify"], run: () => alignBlock(align) });
  registerCommand({ id: "layout.grid.size", title: "Grid size…", section: "Grid", keywords: ["resize", "columns", "rows", "table"], run: openGridPicker });
  for (let cols = 1; cols <= maxSide; cols++)
    registerCommand({ id: `layout.grid.cols.${cols}`, title: `${cols} column${cols > 1 ? "s" : ""}`, section: "Grid", keywords: ["columns", "resize"], run: () => stepGrid({ cols }) });
  registerCommand({ id: "layout.grid.addRow", title: "Add row", section: "Grid", keywords: ["rows", "resize"], run: () => stepGrid((size) => ({ ...size, rows: size.rows + 1 })) });
  registerCommand({ id: "layout.grid.removeRow", title: "Remove row", section: "Grid", keywords: ["rows", "resize"], run: () => stepGrid((size) => ({ ...size, rows: size.rows - 1 })) });
  for (const spacing of spacings)
    registerCommand({ id: `layout.spacing.${spacing.value}`, title: `${spacing.title} spacing`, section: "Section", keywords: ["padding", "space", "band"], run: () => spaceBand(spacing.value) });
  registerCommand({
    id: "layout.header.reset",
    title: "Reset header height",
    section: "Header",
    keywords: ["size", "band"],
    run: () => {
      const header = frameDocument.peek()?.querySelector("header[data-block=band][data-role=header]");
      return header ? setHeaderHeight(header, null) : say("This page has no header band", true);
    },
  });
}
