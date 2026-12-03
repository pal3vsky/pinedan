import { afterEach, describe, expect, it } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adoptSite, describeAdoption, parseAdoptArgs, themeSeed, themesDir } from "../../src/kit/adopt.ts";
import { ScaffoldError } from "../../src/kit/scaffold.ts";
import { siteCssPath, siteJsPath } from "../../src/kit/templates.ts";

const fixtures = join(import.meta.dir, "../core/fixtures/adopt");
const made: string[] = [];

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pinedan-adopt-"));
  made.push(dir);
  return dir;
}

async function legacySite(): Promise<string> {
  const dir = await temp();
  const copy = (from: string, to: string) => cp(join(fixtures, from), join(dir, to));
  await Bun.$`mkdir -p ${join(dir, "benslop/work")} ${join(dir, "classic")}`;
  await copy("classic-web.html", "web.html");
  await copy("classic-bio--contact.html", "bio--contact.html");
  await copy("benslop-about.html", "benslop/about.html");
  await copy("work-pax.html", "benslop/work/pax.html");
  await copy("redirect.html", "classic/index.html");
  await Bun.write(join(dir, "classic.css"), "body { color: #626262; }\n");
  await Bun.write(join(dir, "benslop/style.css"), "body { color: #111; }\n");
  return dir;
}

async function read(dir: string, file: string): Promise<string> {
  return Bun.file(join(dir, file)).text();
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("adopt.ts", () => {
  describe("parseAdoptArgs", () => {
    it("reads the folder and the flags", () => {
      expect(parseAdoptArgs(["site"])).toEqual({ dir: "site", plan: false, dropLegacyCss: false });
      expect(parseAdoptArgs(["--plan", "site", "--drop-legacy-css", "--theme", "danielfreder"])).toEqual({ dir: "site", plan: true, dropLegacyCss: true, theme: "danielfreder" });
    });

    it("refuses a missing folder, unknown flags and a theme without a value", () => {
      expect(() => parseAdoptArgs([])).toThrow(ScaffoldError);
      expect(() => parseAdoptArgs(["site", "--force"])).toThrow("usage: pinedan adopt");
      expect(() => parseAdoptArgs(["site", "--theme"])).toThrow("--theme needs");
      expect(() => parseAdoptArgs(["site", "--theme", "--plan"])).toThrow("--theme needs");
    });
  });

  describe("themeSeed", () => {
    it("reads a bundled theme by name and any css file by path", async () => {
      expect(await themeSeed("danielfreder")).toBe(await Bun.file(join(themesDir, "danielfreder.css")).text());
      const dir = await temp();
      await Bun.write(join(dir, "mine.css"), ":root { --gap: 3px; }\n");
      expect(await themeSeed(join(dir, "mine.css"))).toBe(":root { --gap: 3px; }\n");
    });

    it("refuses a theme that does not exist", async () => {
      expect(themeSeed("nope")).rejects.toThrow("no theme nope");
    });
  });

  describe("adoptSite", () => {
    it("plans every page without writing anything", async () => {
      const dir = await legacySite();
      const before = await read(dir, "web.html");
      const { pages, written } = await adoptSite(dir, { plan: true });
      expect(written).toEqual([]);
      expect(pages.map((page) => page.file)).toEqual(["benslop/about.html", "benslop/work/pax.html", "bio--contact.html", "classic/index.html", "web.html"]);
      const kinds = pages.find((page) => page.file === "web.html")!.steps.map((step) => step.kind);
      expect(kinds.slice(0, 4)).toEqual(["assets", "header", "columns", "image"]);
      expect(kinds.at(-1)).toBe("look");
      expect(pages.find((page) => page.file === "classic/index.html")!.steps).toEqual([]);
      expect(await read(dir, "web.html")).toBe(before);
      expect(await Bun.file(join(dir, "site.css")).exists()).toBe(false);
    });

    it("adopts every page, writes the kit, seeds and links the theme, and marks each look", async () => {
      const dir = await legacySite();
      const { written } = await adoptSite(dir, { dropLegacyCss: true, theme: "danielfreder" });
      expect(written).toEqual(["benslop/about.html", "benslop/work/pax.html", "bio--contact.html", "site.css", "site.js", "theme.css", "web.html"]);
      expect(await read(dir, "site.css")).toBe(await Bun.file(siteCssPath).text());
      expect(await read(dir, "site.js")).toBe(await Bun.file(siteJsPath).text());
      expect(await read(dir, "theme.css")).toBe(await themeSeed("danielfreder"));
      const web = await read(dir, "web.html");
      expect(web).toContain(`<body data-theme="classic">`);
      expect(web).toContain(`<link rel="stylesheet" href="site.css">\n<link rel="stylesheet" href="theme.css">`);
      expect(web).not.toContain("classic.css");
      const pax = await read(dir, "benslop/work/pax.html");
      expect(pax).toContain(`<body data-theme="benslop">`);
      expect(pax).toContain(`href="../../theme.css"`);
      expect(pax).not.toContain("style.css");
    });

    it("does nothing the second time", async () => {
      const dir = await legacySite();
      await adoptSite(dir, { dropLegacyCss: true, theme: "danielfreder" });
      const again = await adoptSite(dir, { dropLegacyCss: true, theme: "danielfreder" });
      expect(again.written).toEqual([]);
      expect(again.pages.every((page) => page.steps.length === 0)).toBe(true);
    });

    it("keeps an existing theme and leaves single-look sites unmarked", async () => {
      const dir = await temp();
      await cp(join(fixtures, "classic-web.html"), join(dir, "web.html"));
      await Bun.write(join(dir, "theme.css"), ":root {\n  --gap: 3px;\n}\n");
      const { written } = await adoptSite(dir, { theme: "danielfreder" });
      expect(written).toEqual(["site.css", "site.js", "web.html"]);
      expect(await read(dir, "theme.css")).toBe(":root {\n  --gap: 3px;\n}\n");
      const web = await read(dir, "web.html");
      expect(web).not.toContain("data-theme");
      expect(web).toContain(`href="classic.css"`);
      expect(web).toContain(`href="theme.css"`);
    });

    it("writes a blank theme when none is given", async () => {
      const dir = await temp();
      await cp(join(fixtures, "classic-web.html"), join(dir, "web.html"));
      await adoptSite(dir);
      expect(await read(dir, "theme.css")).toBe(":root {\n}\n");
    });

    it("refuses a folder that does not exist", async () => {
      expect(adoptSite(join(await temp(), "missing"))).rejects.toThrow("does not exist");
    });
  });

  describe("describeAdoption", () => {
    it("prints each page's steps and the files written", () => {
      const step = { kind: "text" as const, description: "p → text", before: "", after: "" };
      const lines = describeAdoption({ pages: [{ file: "a.html", steps: [step] }, { file: "b.html", steps: [step, step] }, { file: "c.html", steps: [] }], written: ["a.html", "site.css"] }, false);
      expect(lines).toEqual(["a.html: 1 step", "  text       p → text", "b.html: 2 steps", "  text       p → text", "  text       p → text", "c.html: nothing to adopt", "", "wrote a.html, site.css"]);
    });

    it("says when nothing changed and what a plan would do", () => {
      const step = { kind: "assets" as const, description: "link", before: "", after: "" };
      expect(describeAdoption({ pages: [], written: [] }, false)).toEqual(["", "nothing changed"]);
      expect(describeAdoption({ pages: [{ file: "a.html", steps: [step] }], written: [] }, true).at(-1)).toBe("plan: 1 step on 1 page(s); nothing written");
      expect(describeAdoption({ pages: [{ file: "a.html", steps: [step, step] }], written: [] }, true).at(-1)).toBe("plan: 2 steps on 1 page(s); nothing written");
    });
  });
});
