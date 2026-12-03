import { devices } from "./devices.ts";

export type KeyLike = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export const keymap: { keys: string; title: string }[] = [
  { keys: "Mod+K", title: "Command palette" },
  { keys: "Mod+Z", title: "Undo the last saved edit" },
  { keys: "Esc", title: "Select parent, then deselect" },
  { keys: "E", title: "Toggle edit / browse" },
  { keys: "I", title: "Insert a block" },
  { keys: "D", title: "Duplicate the selected block" },
  { keys: "M", title: "Move the selected block: then click where it goes" },
  { keys: "Del", title: "Delete the selected block (Backspace too)" },
  { keys: "Alt+↑", title: "Move the selected block up" },
  { keys: "Alt+↓", title: "Move the selected block down" },
  ...devices.map((device, index) => ({ keys: String(index + 1), title: `Device: ${device.name}` })),
  { keys: "?", title: "Keyboard shortcuts" },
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
  return keys.replace("Mod+", mac ? "⌘" : "Ctrl+").replace("Alt+", mac ? "⌥" : "Alt+");
}
