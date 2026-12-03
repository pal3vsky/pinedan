import { describe, expect, it } from "bun:test";
import { addPage, deletePage, rebaseLinks } from "../../src/core/pages.ts";
import { SourceError } from "../../src/core/source.ts";
import type { Files } from "../../src/core/tabs.ts";

const fixtures = `${import.meta.dir}/fixtures/classic`;
const classic: Files = {};
for (const page of [...new Bun.Glob("**/*.html").scanSync({ cwd: fixtures })].sort()) classic[page] = await Bun.file(`${fixtures}/${page}`).text();

describe("pages.ts", () => {
  describe("rebaseLinks", () => {
    it("rewrites relative links for a page in another folder", () => {
      const html = `<link href="classic.css"><a href="./">home</a><img src="images/a.jpg"><a href="web.html#top">w</a>`;
      expect(rebaseLinks(html, "index.html", "benslop/work/x.html")).toBe(
        `<link href="../../classic.css"><a href="../../">home</a><img src="../../images/a.jpg"><a href="../../web.html#top">w</a>`,
      );
    });

    it("leaves outside, absolute and fragment links alone", () => {
      const html = `<a href="https://x.com">x</a><a href="/root.html">r</a><a href="#top">t</a>`;
      expect(rebaseLinks(html, "index.html", "a/b.html")).toBe(html);
    });

    it("does nothing when the folder is the same page", () => {
      expect(rebaseLinks(`<a href="x.html">x</a>`, "a.html", "a.html")).toBe(`<a href="x.html">x</a>`);
    });
  });

  describe("addPage", () => {
    it("creates the page with the synced menu but no tab of its own", () => {
      const { files } = addPage(classic, { path: "notes.html", template: classic["web.html"]!, base: "web.html" });
      const html = files["notes.html"]!;
      expect(Object.keys(files)).toEqual(["notes.html"]);
      expect(html).toContain(`<li><a href="web.html">web</a></li>`);
      expect(html).not.toContain("notes.html");
      expect(html).not.toContain(`class="active"`);
    });

    it("rebases the copied links into a subfolder", () => {
      const { files } = addPage(classic, { path: "benslop/work/new.html", template: classic["web.html"]!, base: "web.html" });
      expect(files["benslop/work/new.html"]).toContain(`<li><a href="../../web.html">web</a></li>`);
      expect(files["benslop/work/new.html"]).toContain(`href="../../classic.css"`);
    });

    it("defaults the base to the new path", () => {
      expect(addPage(classic, { path: "plain.html", template: "<p>hi</p>" }).files["plain.html"]).toBe("<p>hi</p>");
    });

    it("refuses existing and bad paths", () => {
      expect(() => addPage(classic, { path: "web.html", template: "" })).toThrow("already exists: web.html");
      expect(() => addPage(classic, { path: "../x.html", template: "" })).toThrow(SourceError);
    });
  });

  describe("deletePage", () => {
    it("deletes a page that is not a tab and lists links to it", () => {
      expect(deletePage(classic, "benslop/about.html")).toEqual({
        files: {},
        deleted: ["benslop/about.html"],
        inbound: [
          { page: "benslop/index.html", href: "about.html" },
          { page: "benslop/work/pax.html", href: "../about.html" },
        ],
      });
    });

    it("refuses tabs and missing pages", () => {
      expect(() => deletePage(classic, "web.html")).toThrow("This page is a tab. Remove it from the tabs first.");
      expect(() => deletePage(classic, "gone.html")).toThrow("missing: gone.html");
    });
  });
});
