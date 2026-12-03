import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { formatKeys, groupKeymap, isTyping, keyCommand, keymap, type KeyLike } from "../../src/ui/keymap.ts";

function key(key: string, modifiers: Partial<KeyLike> = {}): KeyLike {
  return { key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...modifiers };
}

describe("keymap.ts", () => {
  describe("keymap", () => {
    it("lists one entry per device preset", () => {
      expect(keymap.filter((entry) => entry.title.startsWith("Device:")).map((entry) => entry.keys)).toEqual(["1", "2", "3", "4", "5"]);
    });
  });

  describe("isTyping", () => {
    const document = new Window().document as unknown as Document;
    document.body.innerHTML = `<input><textarea></textarea><select></select><div contenteditable="true"></div><p></p>`;

    it("is true for form fields and editable content", () => {
      for (const selector of ["input", "textarea", "select", "[contenteditable]"]) expect(isTyping(document.querySelector(selector))).toBe(true);
    });

    it("is false for other elements and non-elements", () => {
      expect(isTyping(document.querySelector("p"))).toBe(false);
      expect(isTyping(document)).toBe(false);
      expect(isTyping(null)).toBe(false);
    });
  });

  describe("keyCommand", () => {
    it("opens the palette with Cmd+K or Ctrl+K, even while typing", () => {
      expect(keyCommand(key("k", { metaKey: true }), true)).toBe("palette.toggle");
      expect(keyCommand(key("K", { ctrlKey: true }), false)).toBe("palette.toggle");
    });

    it("undoes with Cmd+Z only outside text edits", () => {
      expect(keyCommand(key("z", { metaKey: true }), false)).toBe("history.undo");
      expect(keyCommand(key("z", { metaKey: true }), true)).toBeNull();
    });

    it("leaves other modifier chords to the browser", () => {
      for (const chord of [key("z", { metaKey: true, shiftKey: true }), key("s", { metaKey: true }), key("k", { ctrlKey: true, altKey: true }), key("e", { altKey: true })])
        expect(keyCommand(chord, false)).toBeNull();
    });

    it("opens the shortcut list with Cmd+/ or Ctrl+/, even while typing", () => {
      expect(keyCommand(key("/", { metaKey: true }), true)).toBe("help.show");
      expect(keyCommand(key("/", { ctrlKey: true }), false)).toBe("help.show");
    });

    it("maps single keys when not typing", () => {
      expect(keyCommand(key("Escape"), false)).toBe("selection.parent");
      expect(keyCommand(key("e"), false)).toBe("mode.toggle");
      expect(keyCommand(key("?", { shiftKey: true }), false)).toBe("help.show");
    });

    it("maps block keys when not typing", () => {
      expect(keyCommand(key("i"), false)).toBe("structure.insert");
      expect(keyCommand(key("d"), false)).toBe("structure.duplicate");
      expect(keyCommand(key("m"), false)).toBe("structure.pick");
      expect(keyCommand(key("Delete"), false)).toBe("structure.delete");
      expect(keyCommand(key("Backspace"), false)).toBe("structure.delete");
      expect(keyCommand(key("Backspace"), true)).toBeNull();
    });

    it("moves blocks with Alt and the up and down arrows", () => {
      expect(keyCommand(key("ArrowUp", { altKey: true }), false)).toBe("structure.up");
      expect(keyCommand(key("ArrowDown", { altKey: true }), false)).toBe("structure.down");
      expect(keyCommand(key("ArrowDown", { altKey: true }), true)).toBeNull();
      expect(keyCommand(key("ArrowDown", { altKey: true, metaKey: true }), false)).toBeNull();
      expect(keyCommand(key("ArrowUp"), false)).toBeNull();
    });

    it("maps number keys to device presets", () => {
      expect(["1", "2", "3", "4", "5"].map((digit) => keyCommand(key(digit), false))).toEqual([
        "device.responsive",
        "device.desktop",
        "device.laptop",
        "device.iphone",
        "device.pixel",
      ]);
      expect(keyCommand(key("6"), false)).toBeNull();
    });

    it("ignores single keys while typing", () => {
      expect(keyCommand(key("e"), true)).toBeNull();
      expect(keyCommand(key("Escape"), true)).toBeNull();
    });

    it("ignores shifted letters and unbound keys", () => {
      expect(keyCommand(key("E", { shiftKey: true }), false)).toBeNull();
      expect(keyCommand(key("x"), false)).toBeNull();
    });
  });

  describe("formatKeys", () => {
    it("uses the command and option symbols on mac", () => {
      expect(formatKeys("Mod+K", true)).toBe("⌘K");
      expect(formatKeys("Alt+↑", true)).toBe("⌥↑");
    });

    it("uses Ctrl elsewhere", () => {
      expect(formatKeys("Mod+Z", false)).toBe("Ctrl+Z");
      expect(formatKeys("Esc", false)).toBe("Esc");
      expect(formatKeys("Alt+↓", false)).toBe("Alt+↓");
    });
  });
  describe("groupKeymap", () => {
    it("keeps entries in order under their group", () => {
      const groups = groupKeymap([
        { keys: "a", title: "A", group: "One" },
        { keys: "b", title: "B", group: "Two" },
        { keys: "c", title: "C", group: "One" },
      ]);
      expect(groups.map(([group, entries]) => [group, entries.map((entry) => entry.keys)])).toEqual([
        ["One", ["a", "c"]],
        ["Two", ["b"]],
      ]);
    });

    it("groups every shipped shortcut", () => {
      expect(groupKeymap(keymap).map(([group]) => group)).toEqual(["Anywhere", "Editor", "Blocks", "Editing text", "Command palette"]);
    });
  });
});
