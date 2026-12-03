import { describe, expect, it } from "bun:test";
import { SourceError } from "../../src/core/source.ts";
import {
  addTab,
  linkTo,
  readTabs,
  removeTab,
  renamePage,
  renameTab,
  reorderTabs,
  resolveLink,
  syncTabs,
  type Files,
  type Tab,
} from "../../src/core/tabs.ts";

const fixtures = `${import.meta.dir}/fixtures/classic`;
const classic: Files = {};
for (const page of [...new Bun.Glob("**/*.html").scanSync({ cwd: fixtures })].sort()) classic[page] = await Bun.file(`${fixtures}/${page}`).text();

const classicPages = ["bio--contact.html", "index.html", "other.html", "photo--video.html", "web.html"];
const classicTabs: Tab[] = [
  { href: "index.html", label: "installation" },
  { href: "photo--video.html", label: "photo & video" },
  { href: "web.html", label: "web" },
  { href: "other.html", label: "other" },
  { href: "bio--contact.html", label: "bio / contact" },
];

function legacyList(page: string, tabs: Tab[]): string {
  const lines = tabs.map(
    (tab) => `    <li${tab.href === page ? ` class="active"` : ""}><a href="${tab.href === "index.html" ? "./" : tab.href}">${tab.label.replace("&", "&amp;")}</a></li>`,
  );
  return `<ul>\n${lines.join("\n")}\n  </ul>`;
}

function withList(page: string, tabs: Tab[]): string {
  return classic[page]!.replace(/<ul>\n[\s\S]*?<\/ul>/, legacyList(page, tabs));
}

function changedLines(before: string, after: string): { removed: string[]; added: string[] } {
  const a = before.split("\n");
  const b = after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { removed: a.slice(head, a.length - tail), added: b.slice(head, b.length - tail) };
}

const header = (inner: string) => `<!doctype html>
<html>
<body>
<header data-block="band" data-role="header">
  <div data-inner>
    <div data-block="text"><p>dan</p></div>
${inner}  </div>
</header>
<main><p><a href="b.html">see b</a></p></main>
</body>
</html>
`;

const blockNav = (current: string, prefix = "") => `    <nav data-block="tabs">
      <a href="${prefix || "./"}"${current === "index.html" ? ` aria-current="page"` : ""}>home</a>
      <a href="${prefix}b.html"${current === "b.html" ? ` aria-current="page"` : ""}>b</a>
    </nav>
`;

const blocks: Files = {
  "index.html": header(blockNav("index.html")),
  "b.html": header(blockNav("b.html")),
  "sub/c.html": header(blockNav("", "../")),
};

describe("tabs.ts", () => {
  describe("resolveLink", () => {
    it("resolves relative links to site paths with directory indexes", () => {
      expect(resolveLink("benslop/work/pax.html", ".././")).toEqual({ target: "benslop/index.html", suffix: "" });
      expect(resolveLink("benslop/about.html", "../")).toEqual({ target: "index.html", suffix: "" });
      expect(resolveLink("index.html", "web.html?x=1#top")).toEqual({ target: "web.html", suffix: "?x=1#top" });
      expect(resolveLink("index.html", "a%20b.html")?.target).toBe("a b.html");
    });

    it("ignores external, absolute, fragment and malformed links", () => {
      for (const url of ["https://x.com/a.html", "//x.com", "/web.html", "#top", "", "mailto:a@b.c", "http://[bad"]) {
        expect(resolveLink("index.html", url)).toBeNull();
      }
    });
  });

  describe("linkTo", () => {
    it("writes index pages as directories and other pages relative to the linking page", () => {
      expect(linkTo("index.html", "index.html")).toBe("./");
      expect(linkTo("web.html", "photo--video.html")).toBe("photo--video.html");
      expect(linkTo("benslop/work/pax.html", "index.html")).toBe("../../");
      expect(linkTo("benslop/work/pax.html", "benslop/index.html")).toBe("../");
      expect(linkTo("benslop/work/pax.html", "web.html")).toBe("../../web.html");
      expect(linkTo("index.html", "benslop/about.html")).toBe("benslop/about.html");
      expect(linkTo("index.html", "a b.html")).toBe("a%20b.html");
    });
  });

  describe("readTabs", () => {
    it("reads Dan's legacy tabs from the five classic pages and ignores other navs", () => {
      expect(readTabs(classic)).toEqual({ tabs: classicTabs, pages: classicPages, legacy: true, inconsistencies: [] });
    });

    it("reads data-block tabs including pages in subfolders", () => {
      expect(readTabs(blocks)).toEqual({
        tabs: [
          { href: "index.html", label: "home" },
          { href: "b.html", label: "b" },
        ],
        pages: ["index.html", "b.html", "sub/c.html"],
        legacy: false,
        inconsistencies: [],
      });
    });

    it("reports pages whose tabs differ, wrong current markers and missing pages", () => {
      const files = {
        ...classic,
        "web.html": classic["web.html"]!.replace(">web<", ">webs<"),
        "other.html": classic["other.html"]!.replace(`<li class="active">`, "<li>"),
        "index.html": classic["index.html"]!.replace(`<li><a href="web.html">`, `<li class="active"><a href="web.html">`),
      };
      delete (files as Files)["bio--contact.html"];
      expect(readTabs(files).inconsistencies).toEqual([
        { page: "index.html", problem: "wrong current" },
        { page: "other.html", problem: "wrong current" },
        { page: "web.html", problem: "different tabs" },
        { page: "bio--contact.html", problem: "missing page" },
      ]);
    });

    it("is empty when no page has tabs", () => {
      expect(readTabs({ "a.html": "<nav><ul><li><a href='https://x.com'>x</a></li></ul></nav><nav><ul></ul></nav><nav><p></p><p></p></nav><nav><ul><p></p></ul></nav>" })).toEqual({
        tabs: [],
        pages: [],
        legacy: false,
        inconsistencies: [],
      });
    });
  });

  describe("syncTabs", () => {
    it("changes nothing on a consistent site", () => {
      expect(syncTabs(classic).files).toEqual({});
    });

    it("rewrites stray pages to the common tabs and current marker", () => {
      const web = classic["web.html"]!.replace(`<li class="active">`, `<li class="x active">`);
      const files = {
        ...classic,
        "web.html": web.replace(">web<", ">webs<"),
        "other.html": classic["other.html"]!.replace(`<li class="active">`, "<li>").replace(`<li><a href="web.html">`, `<li class="active"><a href="web.html">`),
      };
      expect(syncTabs(files).files).toEqual({ "web.html": web, "other.html": classic["other.html"]! });
    });
  });

  describe("addTab", () => {
    const template = classic["web.html"]!.replace(/<nav>[\s\S]*?<\/nav>\n/, "");

    it("adds exactly one nav line to all five pages and creates the page with the synced nav", () => {
      const result = addTab(classic, { label: "shop & stuff", href: "shop.html", template });
      const tabs = [...classicTabs, { href: "shop.html", label: "shop & stuff" }];
      expect(Object.keys(result.files).sort()).toEqual([...classicPages, "shop.html"].sort());
      for (const page of classicPages) {
        expect(result.files[page]).toBe(withList(page, tabs));
        expect(changedLines(classic[page]!, result.files[page]!)).toEqual({ removed: [], added: [`    <li><a href="shop.html">shop &amp; stuff</a></li>`] });
      }
      expect(result.files["shop.html"]).toBe(classic["web.html"]!.replace(/<ul>\n[\s\S]*?<\/ul>/, legacyList("shop.html", tabs)));
      expect(result.deleted).toEqual([]);
    });

    it("inserts at a given position", () => {
      const result = addTab(classic, { label: "shop", href: "shop.html", template, at: 1 });
      expect(changedLines(classic["index.html"]!, result.files["index.html"]!)).toEqual({ removed: [], added: [`    <li><a href="shop.html">shop</a></li>`] });
      expect(result.files["index.html"]!.indexOf("shop.html")).toBeLessThan(result.files["index.html"]!.indexOf("photo--video.html\">"));
    });

    it("syncs a template that already has a nav", () => {
      const result = addTab(classic, { label: "shop", href: "shop.html", template: classic["index.html"]! });
      expect(result.files["shop.html"]).toBe(classic["index.html"]!.replace(/<ul>\n[\s\S]*?<\/ul>/, legacyList("shop.html", [...classicTabs, { href: "shop.html", label: "shop" }])));
    });

    it("writes correct relative hrefs into a new page in a subfolder", () => {
      const result = addTab(classic, { label: "deep", href: "deep/page.html", template: "<body>\n<p>hi</p>\n</body>" });
      expect(result.files["deep/page.html"]).toContain(`<li><a href="../">installation</a></li>`);
      expect(result.files["deep/page.html"]).toContain(`<li class="active"><a href="page.html">deep</a></li>`);
      expect(result.files["web.html"]).toContain(`<li><a href="deep/page.html">deep</a></li>`);
      expect(result.files["deep/page.html"]!.startsWith("<body>\n<nav>\n  <ul>")).toBe(true);
      expect(readTabs({ ...classic, ...result.files }).inconsistencies).toEqual([]);
    });

    it("adds an aria-current link to data-block tabs and inserts the nav into the header", () => {
      const template = header("");
      const result = addTab(blocks, { label: "c", href: "sub/d.html", template });
      expect(changedLines(blocks["b.html"]!, result.files["b.html"]!)).toEqual({ removed: [], added: [`      <a href="sub/d.html">c</a>`] });
      expect(changedLines(blocks["sub/c.html"]!, result.files["sub/c.html"]!)).toEqual({ removed: [], added: [`      <a href="d.html">c</a>`] });
      expect(result.files["sub/d.html"]).toBe(
        header(`    <nav data-block="tabs">
      <a href="../">home</a>
      <a href="../b.html">b</a>
      <a href="d.html" aria-current="page">c</a>
    </nav>
`),
      );
    });

    it("inserts after the inner start tag, after the body or at the start when there is no better place", () => {
      const empty = { "a.html": `<header data-block="band"><div data-inner></div></header><nav data-block="tabs"></nav>` };
      expect(addTab(empty, { label: "b", href: "b.html", template: `<header><div data-inner></div></header>` }).files["b.html"]).toBe(
        `<header><div data-inner>\n<nav data-block="tabs"><a href="b.html" aria-current="page">b</a></nav></div></header>`,
      );
      expect(addTab(empty, { label: "b", href: "b.html", template: `<p>x</p>` }).files["b.html"]).toBe(`\n<nav data-block="tabs"><a href="b.html" aria-current="page">b</a></nav><p>x</p>`);
    });

    it("builds the first link of an empty nav", () => {
      const files = { "a.html": `<nav data-block="tabs"></nav>` };
      expect(addTab(files, { label: "b", href: "b.html", template: "<p>b</p>" }).files["a.html"]).toBe(`<nav data-block="tabs"><a href="b.html">b</a></nav>`);
    });

    it("returns the template untouched when no page has tabs yet", () => {
      expect(addTab({}, { label: "a", href: "a.html", template: "<p>a</p>" }).files).toEqual({ "a.html": "<p>a</p>" });
    });

    it("refuses existing pages and bad paths", () => {
      expect(() => addTab(classic, { label: "w", href: "web.html", template })).toThrow("already exists: web.html");
      for (const href of ["x.htm", "/x.html", "../x.html", "a//x.html", "./x.html"]) {
        expect(() => addTab(classic, { label: "w", href, template })).toThrow(SourceError);
      }
    });
  });

  describe("renameTab", () => {
    it("changes only the label line on every page", () => {
      const result = renameTab(classic, "photo--video.html", "photos <3");
      expect(Object.keys(result.files).sort()).toEqual(classicPages);
      for (const page of classicPages) {
        const { removed, added } = changedLines(classic[page]!, result.files[page]!);
        expect(removed).toHaveLength(1);
        expect(added).toEqual([removed[0]!.replace("photo &amp; video", "photos &lt;3")]);
      }
    });

    it("renames data-block tabs", () => {
      const result = renameTab(blocks, "b.html", "bee");
      expect(result.files["sub/c.html"]).toBe(blocks["sub/c.html"]!.replace(">b</a>", ">bee</a>"));
    });

    it("refuses unknown tabs", () => {
      expect(() => renameTab(classic, "nope.html", "x")).toThrow("no tab: nope.html");
    });

    it("refuses links without a closing tag", () => {
      expect(() => renameTab({ "a.html": `<nav data-block="tabs"><a href="a.html">a</nav>` }, "a.html", "b")).toThrow("no closing tag");
      expect(() => renameTab({ "a.html": `<nav data-block="tabs"><a href="a.html">a</a>` }, "a.html", "b")).toThrow("no closing tag");
    });
  });

  describe("reorderTabs", () => {
    it("permutes the nav lines and keeps their formatting", () => {
      const order = ["web.html", "index.html", "photo--video.html", "bio--contact.html", "other.html"];
      const result = reorderTabs(classic, order);
      const tabs = order.map((href) => classicTabs.find((tab) => tab.href === href)!);
      for (const page of classicPages) expect(result.files[page]).toBe(withList(page, tabs));
      expect(Object.keys(result.files).sort()).toEqual(classicPages);
    });

    it("changes nothing for the current order", () => {
      expect(reorderTabs(classic, classicTabs.map((tab) => tab.href)).files).toEqual({});
    });

    it("refuses orders that are not a permutation of the tabs", () => {
      expect(() => reorderTabs(classic, ["web.html"])).toThrow("every tab once");
      expect(() => reorderTabs(classic, ["web.html", "web.html", "index.html", "other.html", "nope.html"])).toThrow(SourceError);
    });
  });

  describe("removeTab", () => {
    it("removes the line from every page and reports content links to the page", () => {
      const files = { ...classic, "other.html": classic["other.html"]!.replace("</main>", `<p><a href="web.html#x">web</a></p></main>`) };
      const result = removeTab(files, "web.html");
      const tabs = classicTabs.filter((tab) => tab.href !== "web.html");
      expect(result.files["index.html"]).toBe(withList("index.html", tabs));
      expect(changedLines(classic["index.html"]!, result.files["index.html"]!)).toEqual({ removed: [`    <li><a href="web.html">web</a></li>`], added: [] });
      expect(changedLines(classic["web.html"]!, result.files["web.html"]!)).toEqual({ removed: [`    <li class="active"><a href="web.html">web</a></li>`], added: [] });
      expect(result.inbound).toEqual([{ page: "other.html", href: "web.html#x" }]);
      expect(result.deleted).toEqual([]);
    });

    it("deletes the file on request without rewriting it", () => {
      const result = removeTab(classic, "web.html", { deleteFile: true });
      expect(result.deleted).toEqual(["web.html"]);
      expect(Object.keys(result.files).sort()).toEqual(classicPages.filter((page) => page !== "web.html"));
    });

    it("deletes nothing when the tab's page does not exist", () => {
      const files = { ...classic };
      delete files["web.html"];
      expect(removeTab(files, "web.html", { deleteFile: true }).deleted).toEqual([]);
    });

    it("removes aria-current links from data-block tabs", () => {
      const result = removeTab(blocks, "b.html");
      expect(changedLines(blocks["b.html"]!, result.files["b.html"]!)).toEqual({ removed: [`      <a href="b.html" aria-current="page">b</a>`], added: [] });
      expect(result.inbound).toEqual([{ page: "index.html", href: "b.html" }]);
    });

    it("refuses unknown tabs", () => {
      expect(() => removeTab(classic, "nope.html")).toThrow(SourceError);
    });
  });

  describe("renamePage", () => {
    it("rewrites the tab link on every classic page and moves the file", () => {
      const result = renamePage(classic, "web.html", "websites.html");
      expect(Object.keys(result.files).sort()).toEqual(classicPages.filter((page) => page !== "web.html").concat("websites.html").sort());
      for (const page of classicPages.filter((page) => page !== "web.html")) {
        expect(changedLines(classic[page]!, result.files[page]!)).toEqual({ removed: [`    <li><a href="web.html">web</a></li>`], added: [`    <li><a href="websites.html">web</a></li>`] });
      }
      expect(result.files["websites.html"]).toBe(classic["web.html"]!.replace(`href="web.html"`, `href="websites.html"`));
      expect(result.deleted).toEqual(["web.html"]);
    });

    it("rewrites links from nested pages with the right relative path", () => {
      const result = renamePage(classic, "benslop/about.html", "benslop/bio.html");
      expect(Object.keys(result.files).sort()).toEqual(["benslop/bio.html", "benslop/index.html", "benslop/work/pax.html"]);
      expect(changedLines(classic["benslop/work/pax.html"]!, result.files["benslop/work/pax.html"]!)).toEqual({
        removed: [`    <a href="../about.html">about</a>`],
        added: [`    <a href="../bio.html">about</a>`],
      });
      expect(result.files["benslop/bio.html"]).toBe(classic["benslop/about.html"]!.replace(`href="about.html"`, `href="bio.html"`));
    });

    it("rewrites ../ links into the root and keeps everything else", () => {
      const result = renamePage(classic, "index.html", "home.html");
      expect(changedLines(classic["benslop/about.html"]!, result.files["benslop/about.html"]!)).toEqual({
        removed: [`<p class="quiet"><a href="../">classic site</a></p>`],
        added: [`<p class="quiet"><a href="../home.html">classic site</a></p>`],
      });
      expect(result.files["web.html"]).toBe(classic["web.html"]!.replaceAll(`href="./"`, `href="home.html"`));
    });

    it("rebases every relative link in a page moved to another folder", () => {
      const result = renamePage(classic, "benslop/work/pax.html", "benslop/pax.html");
      const moved = result.files["benslop/pax.html"]!;
      expect(moved).toContain(`<link rel="icon" href="../favicon.svg"`);
      expect(moved).toContain(`<link rel="stylesheet" href="style.css">`);
      expect(moved).toContain(`<a class="name" href="./">dan freder</a>`);
      expect(moved).toContain(`<a href="../images/pax/pax-2022-02-05-06223-rthibodeau.jpg"><img src="../images/pax/pax-2022-02-05-06223-rthibodeau.jpg"`);
      expect(moved).toContain(`<nav class="pager"><a href="work/memory-phase.html">`);
      expect(changedLines(classic["benslop/index.html"]!, result.files["benslop/index.html"]!).added).toEqual([
        classic["benslop/index.html"]!.split("\n").find((line) => line.includes("work/pax.html"))!.replace("work/pax.html", "pax.html"),
      ]);
    });

    it("rewrites links to a page moved deeper using ../../ from nested pages", () => {
      const files = { "a/b/c.html": `<a href="../../x.html?q#h">x</a>`, "x.html": `<a href="a/b/c.html">c</a><a href="#top">top</a>` };
      expect(renamePage(files, "x.html", "a/y.html").files).toEqual({ "a/b/c.html": `<a href="../y.html?q#h">x</a>`, "a/y.html": `<a href="b/c.html">c</a><a href="#top">top</a>` });
    });

    it("refuses missing sources, existing targets and bad paths", () => {
      expect(() => renamePage(classic, "nope.html", "x.html")).toThrow("missing: nope.html");
      expect(() => renamePage(classic, "web.html", "other.html")).toThrow("already exists");
      expect(() => renamePage(classic, "web.html", "../x.html")).toThrow(SourceError);
    });
  });
});
