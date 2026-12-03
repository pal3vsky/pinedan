import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { SourceError, hashSource, locatedElements } from "../../src/core/source.ts";

const page = `<!doctype html>\n<html>\n<body>\n<h1>Hello</h1>\n<img src="a.jpg" alt="old">\n</body>\n</html>\n`;
const h1 = locatedElements(page).findIndex((element) => element.tagName === "h1");
const img = locatedElements(page).findIndex((element) => element.tagName === "img");

let root: string;
let site: Site;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-"));
  await Bun.write(join(root, "index.html"), page);
  await Bun.write(join(root, "work/a.html"), page);
  await Bun.write(join(root, "images/a.jpg"), "");
  await Bun.write(join(root, ".hidden/b.html"), page);
  site = new Site(root);
});

describe("site.ts", () => {
  describe("Site.resolve", () => {
    it("refuses paths outside the site", () => {
      expect(() => site.resolve("../etc/passwd")).toThrow(SourceError);
    });
  });

  describe("Site.read", () => {
    it("refuses missing files", async () => {
      await expect(site.read("nope.html")).rejects.toThrow("missing: nope.html");
    });
  });

  describe("Site.pages", () => {
    it("lists html files and skips hidden folders", async () => {
      expect(await site.pages()).toEqual(["index.html", "work/a.html"]);
    });
  });

  describe("Site.images", () => {
    it("lists image files", async () => {
      expect(await site.images()).toEqual(["images/a.jpg"]);
    });
  });

  describe("Site.apply", () => {
    it("writes a single change to disk and returns the new hash", async () => {
      const result = await site.apply({ kind: "texts", file: "index.html", hash: hashSource(page), id: h1, texts: ["Hi"] });
      const after = await site.read("index.html");
      expect(after).toBe(page.replace("Hello", "Hi"));
      expect(result).toEqual({ file: "index.html", hash: hashSource(after) });
    });

    it("refuses when the file changed since it was served", async () => {
      await expect(site.apply({ kind: "texts", file: "index.html", hash: "stale", id: h1, texts: ["Hi"] })).rejects.toThrow("file changed on disk");
    });
  });

  describe("Site.applyAll", () => {
    it("applies several changes as one undo step", async () => {
      await site.applyAll("index.html", hashSource(page), [
        { kind: "attribute", id: img, name: "src", value: "b.jpg" },
        { kind: "attribute", id: img, name: "alt", value: "new" },
      ]);
      expect(await site.read("index.html")).toBe(page.replace(`src="a.jpg" alt="old"`, `src="b.jpg" alt="new"`));
      await site.undo();
      expect(await site.read("index.html")).toBe(page);
    });

    it("records nothing when the change is a no-op", async () => {
      await site.applyAll("index.html", hashSource(page), [{ kind: "texts", id: h1, texts: ["Hello"] }]);
      expect(site.canUndo).toBe(false);
    });
  });

  describe("Site.undo", () => {
    it("returns null with nothing to undo", async () => {
      expect(await site.undo()).toBeNull();
    });

    it("restores the previous file contents", async () => {
      await site.apply({ kind: "texts", file: "index.html", hash: hashSource(page), id: h1, texts: ["Hi"] });
      expect(await site.undo()).toEqual({ file: "index.html", hash: hashSource(page) });
      expect(await site.read("index.html")).toBe(page);
    });

    it("refuses and clears history when the file was edited elsewhere", async () => {
      await site.apply({ kind: "texts", file: "index.html", hash: hashSource(page), id: h1, texts: ["Hi"] });
      await Bun.write(join(root, "index.html"), "changed");
      await expect(site.undo()).rejects.toThrow("undo history cleared");
      expect(site.canUndo).toBe(false);
    });
  });

  describe("Site.commit", () => {
    it("writes, creates and deletes several files as one undo step", async () => {
      const changed = await site.commit("index.html", { "index.html": "a", "new.html": "b", "work/a.html": null });
      expect(changed).toEqual(["index.html", "new.html", "work/a.html"]);
      expect(await Bun.file(join(root, "work/a.html")).exists()).toBe(false);
      expect(await site.read("new.html")).toBe("b");
      expect(await site.undo()).toEqual({ file: "index.html", hash: hashSource(page) });
      expect(await site.read("index.html")).toBe(page);
      expect(await site.read("work/a.html")).toBe(page);
      expect(await Bun.file(join(root, "new.html")).exists()).toBe(false);
    });

    it("skips files that would not change", async () => {
      expect(await site.commit("index.html", { "index.html": page })).toEqual([]);
      expect(site.canUndo).toBe(false);
    });

    it("refuses to undo when any of the files changed elsewhere", async () => {
      await site.commit("index.html", { "index.html": "a", "work/a.html": "b" });
      await Bun.write(join(root, "work/a.html"), "changed");
      await expect(site.undo()).rejects.toThrow("undo history cleared");
      expect(await site.read("index.html")).toBe("a");
    });

    it("reports an empty hash when the primary file was created and undone", async () => {
      await site.commit("made.html", { "made.html": "x" });
      expect(await site.undo()).toEqual({ file: "made.html", hash: "" });
    });
  });

  describe("Site.transform", () => {
    it("applies an arbitrary edit after the hash check", async () => {
      const result = await site.transform("index.html", hashSource(page), (html) => html.replace("Hello", "Yo"));
      expect(await site.read("index.html")).toBe(page.replace("Hello", "Yo"));
      expect(result.hash).toBe(hashSource(page.replace("Hello", "Yo")));
    });

    it("refuses a stale hash", async () => {
      await expect(site.transform("index.html", "stale", (html) => html)).rejects.toThrow("file changed on disk");
    });
  });

  describe("Site.diff", () => {
    it("is empty outside a git repository", async () => {
      expect(await site.diff()).toBe("");
    });

    it("shows uncommitted changes inside a git repository", async () => {
      await Bun.$`git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm base`.cwd(root).quiet();
      await site.apply({ kind: "texts", file: "index.html", hash: hashSource(page), id: h1, texts: ["Hi"] });
      expect(await site.diff()).toContain("+<h1>Hi</h1>");
    });
  });
});
