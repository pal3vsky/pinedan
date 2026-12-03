import { afterAll, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adoptPage, stepKinds } from "../../../src/core/adopt.ts";
import { Site } from "../../../src/core/site.ts";
import { hashSource } from "../../../src/core/source.ts";
import { routes } from "../../../src/routes/adopt.ts";
import { commands, runCommand } from "../../../src/ui/commands.ts";
import { adoptApi, applyPlan, chosenSteps, closePlan, lineDiff, openPlan, plan, registerAdopt, summarize, toggleDropCss } from "../../../src/ui/adopt/plan.ts";

const web = await Bun.file(`${import.meta.dir}/../../core/fixtures/adopt/classic-web.html`).text();
const realFetch = globalThis.fetch;

let site: Site;
let file = "web.html";
let said: { text: string; error?: boolean }[] = [];
let applied = 0;

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), "pinedan-adopt-ui-"));
  await Bun.write(join(root, "web.html"), web);
  site = new Site(root);
  file = "web.html";
  said = [];
  applied = 0;
  plan.value = null;
  commands.value = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const handler = routes(site)["/__pinedan/api/adopt"]![(init?.method ?? "GET") as "GET" | "POST"]!;
    return handler(new Request(`http://localhost${input}`, init));
  }) as typeof fetch;
  registerAdopt({ file: () => file, applied: () => applied++, say: (text, error) => said.push({ text, error }) });
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("plan.ts", () => {
  describe("registerAdopt", () => {
    it("adds the palette command that opens the plan", async () => {
      expect(commands.value.map((command) => command.title)).toEqual(["Adopt this page into blocks"]);
      runCommand("page.adopt");
      await Bun.sleep(20);
      expect(plan.value?.steps).toEqual(adoptPage(web, { file: "web.html" }).steps);
    });
  });

  describe("openPlan", () => {
    it("loads the plan for the current page", async () => {
      await openPlan();
      expect(plan.value).toMatchObject({ file: "web.html", hash: hashSource(web), dropCss: false, busy: false });
    });

    it("reports a missing page", async () => {
      file = "missing.html";
      await openPlan();
      expect(plan.value).toBeNull();
      expect(said).toEqual([{ text: "missing: missing.html", error: true }]);
    });
  });

  describe("closePlan", () => {
    it("clears the plan", async () => {
      await openPlan();
      closePlan();
      expect(plan.value).toBeNull();
    });
  });

  describe("toggleDropCss", () => {
    it("flips the legacy stylesheet choice", async () => {
      toggleDropCss();
      expect(plan.value).toBeNull();
      await openPlan();
      toggleDropCss();
      expect(plan.value!.dropCss).toBe(true);
    });
  });

  describe("chosenSteps", () => {
    it("includes the legacy stylesheet step only when chosen", async () => {
      await openPlan();
      expect(chosenSteps(plan.value!)).not.toContain("legacy-css");
      expect(chosenSteps({ ...plan.value!, dropCss: true })).toContain("legacy-css");
    });
  });

  describe("lineDiff", () => {
    it("marks added and removed lines and folds unchanged runs", () => {
      expect(lineDiff("a\nb\nc\nd\ne", "x\nb\nc\nd\ny")).toEqual([
        { kind: "del", text: "a" },
        { kind: "add", text: "x" },
        { kind: "same", text: "b" },
        { kind: "gap", text: "…" },
        { kind: "same", text: "d" },
        { kind: "del", text: "e" },
        { kind: "add", text: "y" },
      ]);
      expect(lineDiff("p\nq\nr\ns\nt", "p\nq\nr\ns\nt\nu")).toEqual([
        { kind: "gap", text: "…" },
        { kind: "same", text: "t" },
        { kind: "add", text: "u" },
      ]);
      expect(lineDiff("", "")).toEqual([]);
    });
  });

  describe("summarize", () => {
    it("counts steps per kind in order", () => {
      const step = (kind: "text" | "image") => ({ kind, description: "", before: "", after: "" });
      expect(summarize([step("text"), step("image"), step("text")])).toEqual([
        { kind: "text", count: 2 },
        { kind: "image", count: 1 },
      ]);
    });
  });

  describe("applyPlan", () => {
    it("does nothing without a plan", async () => {
      await applyPlan();
      expect(said).toEqual([]);
    });

    it("writes the adoption and tells the shell", async () => {
      await openPlan();
      toggleDropCss();
      await applyPlan();
      expect(await site.read("web.html")).toBe(adoptPage(web, { file: "web.html", steps: stepKinds }).html);
      expect(plan.value).toBeNull();
      expect(applied).toBe(1);
      expect(said[0]!.text).toMatch(/^Adopted \d+ changes$/);
    });

    it("says so when there is nothing to adopt", async () => {
      await openPlan();
      await applyPlan();
      await openPlan();
      await applyPlan();
      expect(said.at(-1)).toEqual({ text: "Nothing to adopt", error: undefined });
    });

    it("counts a single change in the singular", async () => {
      await Bun.write(site.resolve("one.html"), `<!doctype html><html lang="en"><head><title>x</title></head><body></body></html>`);
      file = "one.html";
      await openPlan();
      await applyPlan();
      expect(said.at(-1)!.text).toBe("Adopted 1 change");
    });

    it("keeps the plan open and reports a conflict", async () => {
      await openPlan();
      await Bun.write(site.resolve("web.html"), `${web}\n`);
      await applyPlan();
      expect(plan.value).toMatchObject({ busy: false });
      expect(said).toEqual([{ text: "file changed on disk, reload the page", error: true }]);
    });

    it("ignores a second apply while busy", async () => {
      await openPlan();
      plan.value = { ...plan.value!, busy: true };
      await applyPlan();
      expect(await site.read("web.html")).toBe(web);
    });
  });

  describe("adoptApi", () => {
    it("falls back to the status text for non-JSON errors", async () => {
      globalThis.fetch = (async () => new Response("boom", { status: 500, statusText: "Server Error" })) as unknown as typeof fetch;
      await expect(adoptApi.plan("web.html")).rejects.toThrow("Server Error");
    });
  });
});
