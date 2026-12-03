import { devices } from "./devices.ts";

export type KeyLike = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export type KeyEntry = { keys: string; title: string; group: string };

export const keymap: KeyEntry[] = [
  { keys: "Mod+K", title: "Command palette", group: "Anywhere" },
  { keys: "Mod+/", title: "Show all keyboard shortcuts", group: "Anywhere" },
  { keys: "?", title: "Show all keyboard shortcuts", group: "Editor" },
  { keys: "Mod+Z", title: "Undo the last saved edit", group: "Editor" },
  { keys: "Esc", title: "Select parent, then deselect", group: "Editor" },
  { keys: "E", title: "Toggle edit / browse", group: "Editor" },
  { keys: "I", title: "Insert a block", group: "Blocks" },
  { keys: "D", title: "Duplicate the selected block", group: "Blocks" },
  { keys: "M", title: "Move the selected block: then click where it goes", group: "Blocks" },
  { keys: "Del", title: "Delete the selected block (Backspace too)", group: "Blocks" },
  { keys: "Alt+↑", title: "Move the selected block up", group: "Blocks" },
  { keys: "Alt+↓", title: "Move the selected block down", group: "Blocks" },
  { keys: "Drag", title: "Reorder a block; drag the header's bottom edge to resize it", group: "Blocks" },
  { keys: "Right-click", title: "Block menu: move to, duplicate, insert, align, delete", group: "Blocks" },
  ...devices.map((device, index) => ({ keys: String(index + 1), title: `Device: ${device.name}`, group: "Editor" })),
  { keys: "Click", title: "Select a block; click text to edit it in place", group: "Editor" },
  { keys: "Mod+B", title: "Bold", group: "Editing text" },
  { keys: "Mod+I", title: "Italic", group: "Editing text" },
  { keys: "Mod+U", title: "Underline", group: "Editing text" },
  { keys: "Shift+Enter", title: "Line break", group: "Editing text" },
  { keys: "Enter", title: "New paragraph (in a single paragraph: save)", group: "Editing text" },
  { keys: "Click outside", title: "Save the text edit", group: "Editing text" },
  { keys: "Esc", title: "Cancel the text edit", group: "Editing text" },
  { keys: "Mod+Z / Mod+Shift+Z", title: "Undo / redo typing", group: "Editing text" },
  { keys: "Up / Down", title: "Move through commands", group: "Command palette" },
  { keys: "Enter", title: "Run the command", group: "Command palette" },
  { keys: "Esc", title: "Close", group: "Command palette" },
];

export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || element.nodeType !== 1) return false;
  return element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName);
}

export function keyCommand(event: KeyLike, typing: boolean): string | null {
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  if (mod && !event.altKey && !event.shiftKey && key === "k") return "palette.toggle";
  if (mod && !event.altKey && key === "/") return "help.show";
  if (typing) return null;
  if (mod && !event.altKey && !event.shiftKey && key === "z") return "history.undo";
  if (event.altKey && !mod && !event.shiftKey && event.key === "ArrowUp") return "structure.up";
  if (event.altKey && !mod && !event.shiftKey && event.key === "ArrowDown") return "structure.down";
  if (mod || event.altKey) return null;
  if (event.key === "Escape") return "selection.parent";
  if (event.key === "?") return "help.show";
  if (event.shiftKey) return null;
  if (key === "e") return "mode.toggle";
  if (key === "i") return "structure.insert";
  if (key === "d") return "structure.duplicate";
  if (key === "m") return "structure.pick";
  if (event.key === "Delete" || event.key === "Backspace") return "structure.delete";
  const device = /^[1-9]$/.test(event.key) ? devices[Number(event.key) - 1] : undefined;
  return device ? `device.${device.id}` : null;
}

export function formatKeys(keys: string, mac: boolean): string {
  return keys.replaceAll("Mod+", mac ? "⌘" : "Ctrl+").replaceAll("Alt+", mac ? "⌥" : "Alt+");
}

export function groupKeymap(entries: KeyEntry[]): [string, KeyEntry[]][] {
  const groups = new Map<string, KeyEntry[]>();
  for (const entry of entries) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  return [...groups];
}
