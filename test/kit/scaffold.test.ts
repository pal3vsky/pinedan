import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ScaffoldError, createSite, parseNewArgs, updateKit } from "../../src/kit/scaffold.ts";
import { blankSite, siteCssPath, siteJsPath } from "../../src/kit/templates.ts";

const made: string[] = [];

async function temp(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pinedan-scaffold-"));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("scaffold.ts", () => {
  describe("createSite", () => {
    it("writes the blank site into a new folder and starts a git repository", async () => {
      const dir = join(await temp(), "site");
      const created = await createSite(dir, "dan freder");
      const expected = await blankSite("dan freder");
      expect(created.files.sort()).toEqual(Object.keys(expected).sort());
      expect(created.git).toBe("initialized");
      for (const [file, content] of Object.entries(expected)) expect(await Bun.file(join(dir, file)).text()).toBe(content);
      expect(await Bun.file(join(dir, ".git/HEAD")).exists()).toBe(true);
    });

    it("fills an empty folder that is already inside a repository without a nested repo", async () => {
      const repo = await temp();
      await Bun.$`git init --quiet`.cwd(repo);
      const dir = join(repo, "site");
      await Bun.$`mkdir ${dir}`;
      const created = await createSite(dir);
      expect(created.git).toBe("existing");
      expect(await Bun.file(join(dir, ".git/HEAD")).exists()).toBe(false);
      expect(await Bun.file(join(dir, "index.html")).text()).toContain("<title>My site</title>");
    });

    it("refuses a folder that has files in it", async () => {
      const dir = await temp();
      await Bun.write(join(dir, "notes.txt"), "keep me");
      await expect(createSite(dir)).rejects.toThrow(ScaffoldError);
      expect(await Bun.file(join(dir, "index.html")).exists()).toBe(false);
    });

    it("passes on errors other than a missing folder", async () => {
      const file = join(await temp(), "file");
      await Bun.write(file, "x");
      await expect(createSite(file)).rejects.toThrow("ENOTDIR");
    });
  });

  describe("updateKit", () => {
    it("overwrites site.css and site.js, reports what changed and never touches theme.css", async () => {
      const dir = join(await temp(), "site");
      await createSite(dir);
      await Bun.write(join(dir, "site.css"), "old");
      await Bun.write(join(dir, "theme.css"), ":root { --color-text: red; }");
      expect(await updateKit(dir)).toEqual([
        { file: "site.css", status: "updated" },
        { file: "site.js", status: "unchanged" },
      ]);
      expect(await Bun.file(join(dir, "site.css")).text()).toBe(await Bun.file(siteCssPath).text());
      expect(await Bun.file(join(dir, "theme.css")).text()).toBe(":root { --color-text: red; }");
    });

    it("creates kit files a site is missing", async () => {
      const dir = await temp();
      expect(await updateKit(dir)).toEqual([
        { file: "site.css", status: "created" },
        { file: "site.js", status: "created" },
      ]);
      expect(await Bun.file(join(dir, "site.js")).text()).toBe(await Bun.file(siteJsPath).text());
      expect(await Bun.file(join(dir, "theme.css")).exists()).toBe(false);
    });

    it("refuses a folder that does not exist", async () => {
      await expect(updateKit(join(await temp(), "missing"))).rejects.toThrow("does not exist");
    });
  });

  describe("parseNewArgs", () => {
    it("reads the folder and an optional name in any order", () => {
      expect(parseNewArgs(["site"])).toEqual({ dir: "site", name: undefined });
      expect(parseNewArgs(["--name", "dan freder", "site"])).toEqual({ dir: "site", name: "dan freder" });
      expect(parseNewArgs(["site", "--name", "x"])).toEqual({ dir: "site", name: "x" });
    });

    it("refuses a missing folder or a --name without a value", () => {
      expect(() => parseNewArgs([])).toThrow("usage");
      expect(() => parseNewArgs(["site", "--name"])).toThrow("--name needs a value");
      expect(() => parseNewArgs(["--name", "--x", "site"])).toThrow("--name needs a value");
    });
  });
});
