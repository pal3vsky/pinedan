import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { annotate } from "../../../src/core/source.ts";
import { commands, runCommand } from "../../../src/ui/commands.ts";
import { select } from "../../../src/ui/selection.ts";
import { insertSection, openGridPicker, openInsert, registerStructureCommands } from "../../../src/ui/structure/commands.ts";
import { connect, frameDocument } from "../../../src/ui/structure/ops.ts";
import { menu, picker } from "../../../src/ui/structure/state.ts";

const kit = await Bun.file(`${import.meta.dir}/../../core/fixtures/blocks.html`).text();
const realFetch = globalThis.fetch;
let bodies: any[];
let said: [string, boolean][];
let document: Document;

function load(html: string): Document {
  const window = new Window({ url: "http://localhost/index.html" });
  Object.defineProperty(window.location, "reload", { value: () => {} });
  window.document.write(annotate(html));
  return window.document as unknown as Document;
}

beforeEach(() => {
  bodies = [];
  said = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init!.body)));
    return Response.json({ file: "index.html", hash: "next" });
  }) as typeof fetch;
  connect({ say: (text, error = false) => said.push([text, error]), changed: () => {} });
  document = load(kit);
  frameDocument.value = document;
  menu.value = null;
  picker.value = null;
  select(null);
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("commands.ts", () => {
  describe("registerStructureCommands", () => {
    it("registers block, grid, section and header commands", () => {
      registerStructureCommands();
      const ids = commands.value.map((command) => command.id);
      for (const id of ["structure.insert", "structure.section", "structure.delete", "structure.duplicate", "structure.up", "structure.down", "layout.align.center", "layout.grid.size", "layout.grid.cols.3", "layout.grid.addRow", "layout.grid.removeRow", "layout.spacing.l", "layout.header.reset"])
        expect(ids).toContain(id);
    });

    it("runs commands against the selection", async () => {
      registerStructureCommands();
      for (const id of ["structure.delete", "structure.duplicate", "structure.up", "structure.down", "layout.align.left", "layout.grid.cols.2", "layout.grid.addRow", "layout.grid.removeRow", "layout.spacing.s"]) runCommand(id);
      await Bun.sleep(5);
      expect(said.every(([, error]) => error)).toBe(true);
      runCommand("layout.header.reset");
      await Bun.sleep(5);
      expect(bodies.at(-1).op).toMatchObject({ kind: "style", prop: "--band-h", value: null });
    });

    it("says when there is no header", async () => {
      registerStructureCommands();
      frameDocument.value = load(`<!doctype html><html><head></head><body><main><section data-block="band"><div data-inner></div></section></main></body></html>`);
      runCommand("layout.header.reset");
      expect(said).toEqual([["This page has no header band", true]]);
    });
  });

  describe("openInsert", () => {
    it("opens the insert menu after the selected block", () => {
      select(document.querySelector<HTMLElement>("[data-block=grid]"));
      openInsert();
      expect(menu.value).toMatchObject({ kind: "flow", view: "list", slot: { index: 2 } });
    });

    it("falls back to the end of the last section", () => {
      openInsert();
      expect(menu.value?.slot.parent).toBe(document.querySelector("section [data-inner]")!);
    });

    it("refuses legacy pages and odd selections", () => {
      select(document.querySelector<HTMLElement>("main"));
      openInsert();
      frameDocument.value = load(`<!doctype html><html><head></head><body><main><p>x</p></main></body></html>`);
      openInsert();
      expect(said).toEqual([
        ["Nothing can be inserted here", true],
        ["Insert works on block pages", true],
      ]);
      expect(menu.value).toBeNull();
    });
  });

  describe("insertSection", () => {
    it("adds a section after the current one", async () => {
      await insertSection();
      expect(bodies[0].op).toMatchObject({ kind: "insert", position: "after", html: expect.stringContaining(`<section data-block="band">`) });
    });

    it("refuses legacy pages and pages without main", async () => {
      frameDocument.value = load(`<!doctype html><html><head></head><body><p>x</p></body></html>`);
      await insertSection();
      frameDocument.value = load(`<!doctype html><html><head></head><body><div data-block="band"><div data-inner></div></div></body></html>`);
      await insertSection();
      expect(said).toEqual([
        ["Sections work on block pages", true],
        ["This page has no main area", true],
      ]);
    });
  });

  describe("openGridPicker", () => {
    it("opens the size picker for the grid around the selection", () => {
      const grid = document.querySelector<HTMLElement>("[data-block=grid]")!;
      select(document.querySelector<HTMLElement>("[data-block=image]"));
      openGridPicker();
      expect(picker.value?.grid).toBe(grid);
    });

    it("needs a grid", () => {
      openGridPicker();
      expect(said).toEqual([["Select a grid first", true]]);
    });
  });
});
