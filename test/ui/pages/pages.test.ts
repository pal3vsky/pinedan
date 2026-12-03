import { describe, expect, it } from "bun:test";
import { band, page, tabs, text } from "../../../src/kit/templates.ts";
import {
  folderOf,
  moveItem,
  newPageHtml,
  pageFileFor,
  pageFileName,
  retitle,
  starterMain,
  stripAnnotations,
} from "../../../src/ui/pages/pages.ts";

const legacy = `<!doctype html>
<html lang="en">
<head>
<title>dan freder - web</title>
<link rel="stylesheet" href="classic.css">
</head>
<body>
<header><a class="sitename" href="./">dan freder</a></header>
<nav><ul><li><a href="./">installation</a></li><li class="active"><a href="web.html">web</a></li></ul></nav>
<main>
<section class="row"><p>old content</p></section>
</main>
</body>
</html>
`;

const kit = page({
  title: "Home",
  cssHref: "site.css",
  jsHref: "site.js",
  header: band({ role: "header", inner: [tabs({ pages: [{ href: "./", label: "home" }], current: "./" })] }),
  main: [band({ inner: [text("<p>hello</p>")] })],
  footer: band({ role: "footer", inner: [text("<p>footer</p>")] }),
});

describe("pages.ts", () => {
  describe("pageFileFor", () => {
    it("slugifies the tab name into a file name", () => {
      expect(pageFileFor("Photo & Vidéo!", [])).toBe("photo-video.html");
    });

    it("adds a number when the name is taken", () => {
      expect(pageFileFor("web", ["web.html", "web-2.html"])).toBe("web-3.html");
    });

    it("puts the file in a folder", () => {
      expect(pageFileFor("New Work", ["benslop/work/new-work.html"], "benslop/work")).toBe("benslop/work/new-work-2.html");
    });

    it("falls back to page when nothing is left", () => {
      expect(pageFileFor("???", [])).toBe("page.html");
    });
  });

  describe("folderOf", () => {
    it("is the page's folder", () => {
      expect(folderOf("benslop/work/pax.html")).toBe("benslop/work");
      expect(folderOf("index.html")).toBe("");
    });
  });

  describe("pageFileName", () => {
    it("adds .html when missing", () => {
      expect(pageFileName(" about ")).toBe("about.html");
    });

    it("keeps an existing extension and drops leading slashes", () => {
      expect(pageFileName("/work/a.html")).toBe("work/a.html");
    });
  });

  describe("stripAnnotations", () => {
    it("removes the editor's ids and hash", () => {
      expect(stripAnnotations(`<html data-pd="0" data-pd-hash="abc"><p data-pd="5">x</p></html>`)).toBe("<html><p>x</p></html>");
    });
  });

  describe("retitle", () => {
    it("replaces the page part of a site title", () => {
      expect(retitle("dan freder - installation", "Sound Art")).toBe("dan freder - Sound Art");
    });

    it("uses the label when the title has no separator", () => {
      expect(retitle("Home", "About")).toBe("About");
    });
  });

  describe("starterMain", () => {
    it("is a band with a heading and a prompt", () => {
      expect(starterMain("A & B")).toContain("<h1>A &amp; B</h1><p>Start writing here.</p>");
    });
  });

  describe("newPageHtml", () => {
    it("copies a legacy page and swaps its title and main", () => {
      const html = newPageHtml(legacy, "Sound Art");
      expect(html).toContain("<title>dan freder - Sound Art</title>");
      expect(html).toContain('<link rel="stylesheet" href="classic.css">');
      expect(html).toContain("<nav><ul>");
      expect(html).not.toContain("old content");
      expect(html).toContain('<main>\n<section data-block="band">');
    });

    it("treats a legacy page with kit blocks in main as legacy", () => {
      const mixed = legacy.replace("<p>old content</p>", '<div data-block="band"></div>');
      expect(newPageHtml(mixed, "x")).toContain('<link rel="stylesheet" href="classic.css">');
    });

    it("builds a kit page around the site's header and footer", () => {
      const html = newPageHtml(kit, "About");
      expect(html).toContain("<title>About</title>");
      expect(html).toContain('<header data-block="band" data-role="header">');
      expect(html).toContain('<nav data-block="tabs">');
      expect(html).toContain('<footer data-block="band" data-role="footer">');
      expect(html).toContain("<h1>About</h1>");
      expect(html).toContain('<link rel="stylesheet" href="site.css">');
    });

    it("keeps the reference's relative kit asset paths", () => {
      const nested = kit.replace('href="site.css"', 'href="../site.css"').replace('src="site.js"', 'src="../site.js"');
      expect(newPageHtml(nested, "x")).toContain('<script src="../site.js" defer></script>');
    });

    it("makes a minimal kit page without a reference", () => {
      const html = newPageHtml(null, "Fresh <page>");
      expect(html).toContain("<title>Fresh &lt;page&gt;</title>");
      expect(html).toContain('<link rel="stylesheet" href="site.css">');
      expect(html).not.toContain("<header");
    });
  });

  describe("moveItem", () => {
    it("moves an item down before the target index", () => {
      expect(moveItem(["a", "b", "c", "d"], 0, 3)).toEqual(["b", "c", "a", "d"]);
    });

    it("moves an item to the end", () => {
      expect(moveItem(["a", "b", "c"], 0, 3)).toEqual(["b", "c", "a"]);
    });

    it("moves an item up", () => {
      expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    });

    it("leaves the order alone when dropped in place", () => {
      expect(moveItem(["a", "b", "c"], 1, 2)).toEqual(["a", "b", "c"]);
    });
  });
});
