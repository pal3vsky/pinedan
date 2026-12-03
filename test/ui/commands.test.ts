import { beforeEach, describe, expect, it } from "bun:test";
import { commands, registerCommand, runCommand, searchCommands, unregisterCommand, type Command } from "../../src/ui/commands.ts";

function command(id: string, title: string, extra: Partial<Command> = {}): Command {
  return { id, title, run: () => {}, ...extra };
}

beforeEach(() => {
  commands.value = [];
});

describe("commands.ts", () => {
  describe("registerCommand", () => {
    it("adds commands in registration order", () => {
      registerCommand(command("a", "A"));
      registerCommand(command("b", "B"));
      expect(commands.value.map((each) => each.id)).toEqual(["a", "b"]);
    });

    it("replaces a command with the same id in place", () => {
      registerCommand(command("a", "A"));
      registerCommand(command("b", "B"));
      registerCommand(command("a", "A2"));
      expect(commands.value.map((each) => each.title)).toEqual(["A2", "B"]);
    });

    it("returns a function that unregisters the command", () => {
      const remove = registerCommand(command("a", "A"));
      remove();
      expect(commands.value).toEqual([]);
    });
  });

  describe("unregisterCommand", () => {
    it("removes only the matching id", () => {
      registerCommand(command("a", "A"));
      registerCommand(command("b", "B"));
      unregisterCommand("a");
      expect(commands.value.map((each) => each.id)).toEqual(["b"]);
    });
  });

  describe("runCommand", () => {
    it("runs the command and reports success", () => {
      let ran = 0;
      registerCommand(command("a", "A", { run: () => ran++ }));
      expect(runCommand("a")).toBe(true);
      expect(ran).toBe(1);
    });

    it("returns false for an unknown id", () => {
      expect(runCommand("missing")).toBe(false);
    });
  });

  describe("searchCommands", () => {
    const list = [
      command("mode", "Toggle edit / browse", { keywords: ["mode"] }),
      command("laptop", "Laptop 1366×768", { section: "Device", keywords: ["preset"] }),
      command("bio", "bio--contact.html", { section: "Page", keywords: ["go", "open"] }),
      command("parent", "Select parent"),
    ];

    it("returns everything in order for a blank query", () => {
      expect(searchCommands(list, " ")).toBe(list);
    });

    it("ranks title matches first", () => {
      expect(searchCommands(list, "lap").map((each) => each.id)[0]).toBe("laptop");
    });

    it("matches keywords and sections", () => {
      expect(searchCommands(list, "preset").map((each) => each.id)).toEqual(["laptop"]);
      expect(searchCommands(list, "device").map((each) => each.id)).toEqual(["laptop"]);
    });

    it("matches tokens split across title and keywords", () => {
      expect(searchCommands(list, "go bio").map((each) => each.id)).toEqual(["bio"]);
    });

    it("drops commands that do not match", () => {
      expect(searchCommands(list, "qqq")).toEqual([]);
    });
  });
});
