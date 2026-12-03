import { describe, expect, it } from "bun:test";
import {
  band,
  blankSite,
  cell,
  divider,
  embed,
  escapeHtml,
  gallery,
  grid,
  image,
  indent,
  linkEmbed,
  favicon,
  kitSource,
  page,
  pager,
  siteCssPath,
  siteJsPath,
  spacer,
  tabs,
  text,
  themeCss,
} from "../../src/kit/templates.ts";
import { showcase, showcaseShort } from "./fixtures/showcase.ts";

describe("templates.ts", () => {
  describe("escapeHtml", () => {
    it("escapes markup characters and keeps quotes and spaces", () => {
      expect(escapeHtml(`a <b> & "c" d`)).toBe(`a &lt;b&gt; &amp; "c" d`);
    });
  });

  describe("indent", () => {
    it("prefixes every non-empty line with two spaces per level", () => {
      expect(indent("<a>\n  <b>\n\n</a>", 2)).toBe("    <a>\n      <b>\n\n    </a>");
    });

    it("returns the input unchanged at level zero", () => {
      expect(indent("<a>\n</a>", 0)).toBe("<a>\n</a>");
    });
  });

  describe("text", () => {
    it("wraps trusted inner html on one line", () => {
      expect(text("<p>Body with <strong>rich</strong> text.</p>")).toBe(
        `<div data-block="text"><p>Body with <strong>rich</strong> text.</p></div>`,
      );
    });

    it("adds data-align when given", () => {
      expect(text("<p>x</p>", "right")).toBe(`<div data-block="text" data-align="right"><p>x</p></div>`);
    });

    it("adds a muted tone after the alignment", () => {
      expect(text("<p>2022</p>", undefined, "muted")).toBe(`<div data-block="text" data-tone="muted"><p>2022</p></div>`);
    });
  });

  describe("image", () => {
    it("renders a lazy image in a figure", () => {
      expect(image({ src: "images/x/a.jpg", alt: "A" })).toBe(
        `<figure data-block="image"><img src="images/x/a.jpg" alt="A" loading="lazy"></figure>`,
      );
    });

    it("wraps in a link, adds a caption and alignment", () => {
      expect(image({ src: "a.jpg", alt: "A", href: "big.jpg", caption: "Fish & <chips>", align: "center" })).toBe(
        `<figure data-block="image" data-align="center"><a href="big.jpg"><img src="a.jpg" alt="A" loading="lazy"></a><figcaption>Fish &amp; &lt;chips&gt;</figcaption></figure>`,
      );
    });

    it("escapes attributes", () => {
      expect(image({ src: "a.jpg?x=1&y=2", alt: `say "hi"` })).toBe(
        `<figure data-block="image"><img src="a.jpg?x=1&amp;y=2" alt="say &quot;hi&quot;" loading="lazy"></figure>`,
      );
    });

    it("writes an empty alt as alt=\"\"", () => {
      expect(image({ src: "a.jpg", alt: "" })).toBe(`<figure data-block="image"><img src="a.jpg" alt="" loading="lazy"></figure>`);
    });
  });

  describe("embed", () => {
    it("renders the iframe on its own indented line with a default ratio", () => {
      expect(embed({ url: "https://youtu.be/ID", src: "https://www.youtube-nocookie.com/embed/ID", title: "Clip" })).toBe(
        [
          `<div data-block="embed" data-src="https://youtu.be/ID" style="--ratio: 16/9">`,
          `  <iframe src="https://www.youtube-nocookie.com/embed/ID" title="Clip" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`,
          `</div>`,
        ].join("\n"),
      );
    });

    it("uses a custom ratio and escapes the urls", () => {
      expect(embed({ url: "https://a.com/?a=1&b=2", src: "s", title: `"t"`, ratio: "4/3" })).toStartWith(
        `<div data-block="embed" data-src="https://a.com/?a=1&amp;b=2" style="--ratio: 4/3">\n  <iframe src="s" title="&quot;t&quot;"`,
      );
    });
  });

  describe("linkEmbed", () => {
    it("renders a link card", () => {
      expect(linkEmbed({ url: "https://example.com/?a&b", label: "A & B" })).toBe(
        `<a data-block="embed" data-kind="link" href="https://example.com/?a&amp;b">A &amp; B</a>`,
      );
    });
  });

  describe("cell", () => {
    it("indents each child block one level", () => {
      expect(cell([text("<p>a</p>"), divider()], "center")).toBe(
        `<div data-block="cell" data-align="center">\n  <div data-block="text"><p>a</p></div>\n  <hr data-block="divider">\n</div>`,
      );
    });

    it("renders an empty cell on one line", () => {
      expect(cell([])).toBe(`<div data-block="cell"></div>`);
    });
  });

  describe("grid", () => {
    it("nests cells and their children two spaces per level", () => {
      expect(grid({ cols: 2, cells: [cell([spacer(8)]), cell([])] })).toBe(
        [
          `<div data-block="grid" data-cols="2">`,
          `  <div data-block="cell">`,
          `    <div data-block="spacer" style="--size: 8px"></div>`,
          `  </div>`,
          `  <div data-block="cell"></div>`,
          `</div>`,
        ].join("\n"),
      );
    });

    it("writes a cell ratio for uniformly cropped images", () => {
      expect(grid({ cols: 3, cells: [], ratio: "4/3" })).toBe(`<div data-block="grid" data-cols="3" style="--cell-ratio: 4/3"></div>`);
    });

    it("writes custom column widths and keeps the row on phones", () => {
      expect(grid({ cols: 2, cells: [], ratio: "4/3", columns: "3fr 2fr", stack: "never" })).toBe(
        `<div data-block="grid" data-cols="2" data-stack="never" style="--cell-ratio: 4/3; --columns: 3fr 2fr"></div>`,
      );
    });

    it("indents multi-line embeds inside cells", () => {
      const html = grid({ cols: 1, cells: [cell([embed({ url: "u", src: "s", title: "t" })])] });
      expect(html.split("\n").map((line) => line.match(/^ */)![0].length)).toEqual([0, 2, 4, 6, 4, 2, 0]);
    });
  });

  describe("gallery", () => {
    it("puts one image block per line and defaults to three columns", () => {
      const a = image({ src: "a.jpg", alt: "A" });
      const b = image({ src: "b.jpg", alt: "B", href: "b-full.jpg" });
      expect(gallery({ images: [a, b] })).toBe([`<div data-block="gallery" data-cols="3">`, `  ${a}`, `  ${b}`, `</div>`].join("\n"));
    });

    it("writes the columns and a crop ratio", () => {
      expect(gallery({ cols: 4, ratio: "1", images: [] })).toBe(`<div data-block="gallery" data-cols="4" style="--cell-ratio: 1"></div>`);
    });
  });

  describe("tabs", () => {
    it("marks the current page and escapes labels", () => {
      expect(
        tabs({
          pages: [
            { href: "./", label: "installation" },
            { href: "photo--video.html", label: "photo & video" },
          ],
          current: "./",
        }),
      ).toBe(
        [
          `<nav data-block="tabs">`,
          `  <a href="./" aria-current="page">installation</a>`,
          `  <a href="photo--video.html">photo &amp; video</a>`,
          `</nav>`,
        ].join("\n"),
      );
    });
  });

  describe("pager", () => {
    it("renders a two-cell row that never stacks, next aligned right", () => {
      expect(pager({ prev: { href: "a.html", label: "A & B" }, next: { href: "c.html", label: "C" } })).toBe(
        [
          `<div data-block="grid" data-cols="2" data-stack="never">`,
          `  <div data-block="cell">`,
          `    <div data-block="text"><p><a href="a.html">← A &amp; B</a></p></div>`,
          `  </div>`,
          `  <div data-block="cell" data-align="right">`,
          `    <div data-block="text"><p><a href="c.html">C →</a></p></div>`,
          `  </div>`,
          `</div>`,
        ].join("\n"),
      );
    });

    it("leaves a missing side as an empty cell", () => {
      expect(pager({ next: { href: "c.html", label: "C" } })).toContain(`  <div data-block="cell"></div>\n`);
      expect(pager({ prev: { href: "a.html", label: "A" } })).toContain(`  <div data-block="cell" data-align="right"></div>\n`);
    });
  });

  describe("spacer", () => {
    it("sets its size in pixels", () => {
      expect(spacer(48)).toBe(`<div data-block="spacer" style="--size: 48px"></div>`);
    });
  });

  describe("divider", () => {
    it("is an hr block", () => {
      expect(divider()).toBe(`<hr data-block="divider">`);
    });
  });

  describe("band", () => {
    it("renders a section with an inner flow", () => {
      expect(band({ align: "center", inner: [text("<h2>Title</h2>")] })).toBe(
        [
          `<section data-block="band" data-align="center">`,
          `  <div data-inner>`,
          `    <div data-block="text"><h2>Title</h2></div>`,
          `  </div>`,
          `</section>`,
        ].join("\n"),
      );
    });

    it("uses the role as the tag and writes height and background as custom properties", () => {
      expect(band({ role: "header", height: 120, background: "#fff", inner: [] })).toBe(
        [
          `<header data-block="band" data-role="header" style="--band-h: 120px; --band-bg: #fff">`,
          `  <div data-inner></div>`,
          `</header>`,
        ].join("\n"),
      );
    });

    it("writes a split layout after the role", () => {
      expect(band({ role: "header", layout: "split", align: "left", inner: [] })).toStartWith(
        `<header data-block="band" data-role="header" data-layout="split" data-align="left">`,
      );
    });

    it("drops the side gutter with data-gutter after the alignment", () => {
      expect(band({ align: "left", gutter: "none", inner: [] })).toStartWith(`<section data-block="band" data-align="left" data-gutter="none">`);
    });

    it("renders a footer band", () => {
      expect(band({ role: "footer", inner: [] })).toStartWith(`<footer data-block="band" data-role="footer">`);
    });
  });

  describe("page", () => {
    it("writes the document skeleton with body and main children unindented", () => {
      const html = page({
        title: "A & B",
        cssHref: "../site.css",
        jsHref: "../site.js",
        header: band({ role: "header", inner: [] }),
        main: [band({ inner: [] }), band({ inner: [] })],
        footer: band({ role: "footer", inner: [] }),
      });
      expect(html).toBe(
        [
          "<!doctype html>",
          `<html lang="en">`,
          "<head>",
          `<meta charset="utf-8">`,
          `<meta name="viewport" content="width=device-width, initial-scale=1">`,
          "<title>A &amp; B</title>",
          `<link rel="stylesheet" href="../site.css">`,
          `<script src="../site.js" defer></script>`,
          "</head>",
          "<body>",
          `<header data-block="band" data-role="header">`,
          `  <div data-inner></div>`,
          `</header>`,
          "<main>",
          `<section data-block="band">`,
          `  <div data-inner></div>`,
          `</section>`,
          `<section data-block="band">`,
          `  <div data-inner></div>`,
          `</section>`,
          "</main>",
          `<footer data-block="band" data-role="footer">`,
          `  <div data-inner></div>`,
          `</footer>`,
          "</body>",
          "</html>",
          "",
        ].join("\n"),
      );
    });
  });

  describe("page", () => {
    it("links the icon, the theme after the kit stylesheet, and a description", () => {
      const html = page({
        title: "T",
        cssHref: "site.css",
        jsHref: "site.js",
        themeHref: "theme.css",
        iconHref: "favicon.svg",
        description: `a "b"`,
        header: "<header></header>",
        main: [],
      });
      expect(html).toContain("<main>\n</main>\n</body>");
      expect(html).toContain(
        [
          "<title>T</title>",
          `<meta name="description" content="a &quot;b&quot;">`,
          `<link rel="icon" href="favicon.svg" type="image/svg+xml">`,
          `<link rel="stylesheet" href="site.css">`,
          `<link rel="stylesheet" href="theme.css">`,
          `<script src="site.js" defer></script>`,
        ].join("\n"),
      );
    });
  });

  describe("themeCss", () => {
    it("redeclares the main tokens on :root", () => {
      const css = themeCss();
      expect(css).toStartWith(":root {\n");
      for (const token of ["--font-body", "--font-heading", "--color-text", "--color-accent", "--max-width", "--measure"])
        expect(css).toContain(`  ${token}: `);
      expect(css).toEndWith("}\n");
    });
  });

  describe("favicon", () => {
    it("draws the first letter of the name, escaped", () => {
      expect(favicon("dan freder")).toContain(`fill="#fff">D</text>`);
      expect(favicon("<b>")).toContain(`>&lt;</text>`);
    });

    it("falls back to S for an empty name", () => {
      expect(favicon("  ")).toContain(">S</text>");
    });
  });

  describe("kitSource", () => {
    it("reads the kit stylesheet and script", async () => {
      expect(await kitSource("site.css")).toBe(await Bun.file(siteCssPath).text());
      expect(await kitSource("site.js")).toBe(await Bun.file(siteJsPath).text());
    });
  });

  describe("blankSite", () => {
    it("returns the index page, kit, theme and favicon", async () => {
      const files = await blankSite("Fish & Chips");
      expect(Object.keys(files).sort()).toEqual(["favicon.svg", "index.html", "site.css", "site.js", "theme.css"]);
      expect(files["site.css"]).toBe(await Bun.file(siteCssPath).text());
      expect(files["site.js"]).toBe(await Bun.file(siteJsPath).text());
      expect(files["theme.css"]).toBe(themeCss());
      expect(files["favicon.svg"]).toBe(favicon("Fish & Chips"));
      expect(files["index.html"]).toContain("<title>Fish &amp; Chips</title>");
      expect(files["index.html"]).toContain(`<link rel="icon" href="favicon.svg" type="image/svg+xml">\n<link rel="stylesheet" href="site.css">\n<link rel="stylesheet" href="theme.css">`);
      expect(files["index.html"]).toContain(
        [
          `<header data-block="band" data-role="header" data-layout="split" style="--band-h: 120px">`,
          `  <div data-inner>`,
          `    <div data-block="text"><p><a href="./">Fish &amp; Chips</a></p></div>`,
          `    <nav data-block="tabs">`,
          `      <a href="./" aria-current="page">home</a>`,
          `    </nav>`,
          `  </div>`,
          `</header>`,
        ].join("\n"),
      );
      expect(files["index.html"]).toContain(`<div data-block="text"><h1>Welcome</h1>`);
      expect(files["index.html"]).toContain(`<footer data-block="band" data-role="footer">`);
    });

    it("defaults the site name", async () => {
      expect((await blankSite())["index.html"]).toContain("<title>My site</title>");
    });
  });

  describe("showcase fixtures", () => {
    it("match the committed html", async () => {
      expect(await Bun.file(`${import.meta.dir}/fixtures/showcase.html`).text()).toBe(showcase());
      expect(await Bun.file(`${import.meta.dir}/fixtures/showcase-short.html`).text()).toBe(showcaseShort());
    });
  });
});
