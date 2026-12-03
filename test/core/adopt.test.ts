import { describe, expect, it } from "bun:test";
import {
  addKitAssets,
  adoptPage,
  adoptPlan,
  changedLines,
  convertBand,
  convertClassicHeader,
  convertColumns,
  convertEmbed,
  convertGallery,
  convertImage,
  convertLoose,
  convertPager,
  convertTabs,
  convertText,
  defaultSteps,
  dropLegacyCss,
  kitHref,
  lookOf,
  markLook,
  pageLook,
  stepKinds,
  unwrapContainer,
} from "../../src/core/adopt.ts";
import { blockTree, blocks, type BlockNode } from "../../src/core/blocks.ts";
import { SourceError, locatedElements } from "../../src/core/source.ts";

const fixtures = `${import.meta.dir}/fixtures/adopt`;

const pages: Record<string, string> = {
  "classic-index.html": "index.html",
  "classic-other.html": "other.html",
  "classic-photo--video.html": "photo--video.html",
  "classic-web.html": "web.html",
  "classic-bio--contact.html": "bio--contact.html",
  "redirect.html": "classic/index.html",
  "benslop-index.html": "benslop/index.html",
  "benslop-about.html": "benslop/about.html",
  "work-df.html": "benslop/work/df.html",
  "work-pax.html": "benslop/work/pax.html",
};

async function fixture(name: string): Promise<string> {
  return Bun.file(`${fixtures}/${name}`).text();
}

function idOf(html: string, match: (tag: string, attrs: Record<string, string>) => boolean, nth = 0): number {
  const elements = locatedElements(html);
  const found = elements.filter((element) => match(element.tagName, Object.fromEntries(element.attrs.map((attr) => [attr.name, attr.value]))));
  return elements.indexOf(found[nth]!);
}

function tagId(html: string, tag: string, nth = 0): number {
  return idOf(html, (name) => name === tag, nth);
}

function invalidNesting(nodes: BlockNode[], parent: BlockNode | null = null): string[] {
  return nodes.flatMap((node) => [
    ...(parent && !blocks[parent.type].canContain(node.type) ? [`${node.type} in ${parent.type}`] : []),
    ...invalidNesting(node.children, node),
  ]);
}

function page(body: string, head = `<link rel="stylesheet" href="style.css">`): string {
  return `<!doctype html>\n<html lang="en">\n<head>\n<title>t</title>\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}

describe("adopt.ts", () => {
  describe("adoptPage", () => {
    for (const [name, file] of Object.entries(pages)) {
      it(`adopts ${file} exactly as the golden copy`, async () => {
        const { html } = adoptPage(await fixture(name), { file });
        expect(html).toBe(await fixture(name.replace(".html", ".adopted.html")));
      });

      it(`leaves ${file} with only valid block nesting and nothing left to adopt`, async () => {
        const adopted = await fixture(name.replace(".html", ".adopted.html"));
        expect(invalidNesting(blockTree(adopted))).toEqual([]);
        expect(adoptPage(adopted, { file }).steps).toEqual([]);
      });
    }

    it("keeps every text, link and image of the page", async () => {
      for (const name of Object.keys(pages)) {
        const before = await fixture(name);
        const after = await fixture(name.replace(".html", ".adopted.html"));
        const facts = (html: string) => [...html.matchAll(/(?:href|src|alt)="[^"]*"|>[^<]+</g)].map((match) => match[0]).filter((fact) => fact.trim() !== "><" && !/^>\s+<$/.test(fact));
        const kept = facts(after);
        for (const fact of facts(before)) expect(kept).toContain(fact);
      }
    });

    it("converts the classic page with one step per recognised element", async () => {
      const { steps } = adoptPage(await fixture("classic-bio--contact.html"), { file: "bio--contact.html" });
      expect(steps.map((step) => step.kind)).toEqual(["assets", "header", "columns", "image", "text"]);
      expect(steps[2]!.description).toBe("section.row.third → band with a 2-column grid");
      expect(steps[2]!.before.startsWith(`<section class="row third">\n<div class="col media">\n<img`)).toBe(true);
      expect(steps[2]!.after.startsWith(`<section data-block="band">\n<div data-inner>\n<div class="row third" data-block="grid" data-cols="2" style="--columns: 34fr 66fr">\n<div class="col media" data-block="cell">\n<img`)).toBe(true);
    });

    it("only runs the chosen steps", async () => {
      const html = await fixture("classic-web.html");
      const { html: out, steps } = adoptPage(html, { file: "web.html", steps: ["assets", "image"] });
      expect(steps.map((step) => step.kind)).toEqual(["assets"]);
      expect(out).not.toContain("data-block");
    });

    it("drops the legacy stylesheet only when asked", async () => {
      const html = await fixture("classic-web.html");
      expect(adoptPage(html, { file: "web.html" }).html).toContain(`href="classic.css"`);
      const { html: out, steps } = adoptPage(html, { file: "web.html", steps: stepKinds });
      expect(out).not.toContain(`href="classic.css"`);
      expect(out).toContain("fonts.googleapis.com/css2");
      expect(steps.at(-1)!.kind).toBe("legacy-css");
    });

    it("leaves redirect pages alone", async () => {
      expect(adoptPage(await fixture("redirect.html"), { file: "classic/index.html" }).steps).toEqual([]);
    });

    it("defaults to index.html and the default steps", () => {
      const html = page(`<main>\n<p>hi</p>\n</main>`);
      expect(adoptPage(html)).toEqual(adoptPage(html, { file: "index.html", steps: defaultSteps }));
      expect(defaultSteps).not.toContain("legacy-css");
    });

    it("adopts generic markup: sections, loose text, images and embeds", () => {
      const html = page(
        [
          "<main>",
          "<h2>Hello</h2>",
          "<p>intro</p>",
          "<section>",
          `<img src="a.jpg" alt="a">`,
          `<iframe src="https://player.vimeo.com/video/123"></iframe>`,
          `<iframe src="https://example.com/widget"></iframe>`,
          "<ul><li>raw</li></ul>",
          "</section>",
          "<hr>",
          "</main>",
          "<footer><span>bye</span></footer>",
        ].join("\n"),
      );
      const { html: out, steps } = adoptPage(html);
      expect(steps.map((step) => step.description)).toEqual([
        "link the kit's site.css and site.js",
        "h2 → wrapped in a band",
        "h2 → text",
        "section → band",
        "img → image",
        "iframe → embed",
        "footer → footer band",
        "span → text",
      ]);
      expect(out).toContain(`<section data-block="band">\n<div data-inner>\n<div data-block="text">\n<h2>Hello</h2>\n<p>intro</p>\n</div>\n</div>\n</section>`);
      expect(out).toContain(`<div data-block="embed" data-src="https://vimeo.com/123" style="--ratio: 16/9"><iframe src="https://player.vimeo.com/video/123"></iframe></div>`);
      expect(out).toContain(`<iframe src="https://example.com/widget"></iframe>\n<ul><li>raw</li></ul>`);
      expect(out).toContain(`<footer data-block="band" data-role="footer"><div data-inner><div data-block="text"><p><span>bye</span></p></div></div></footer>`);
      expect(invalidNesting(blockTree(out))).toEqual([]);
    });

    it("leaves wrappers with extra attributes raw", () => {
      const html = page(`<main>\n<section><div class="media" data-x></div></section>\n</main>`);
      expect(adoptPage(html).steps.map((step) => step.kind)).toEqual(["assets", "band"]);
    });
  });

  describe("adoptPlan", () => {
    it("lists the steps without the html", async () => {
      const html = await fixture("work-pax.html");
      expect(adoptPlan(html, { file: "benslop/work/pax.html" })).toEqual(adoptPage(html, { file: "benslop/work/pax.html" }).steps);
      expect(adoptPlan(page(""))).toEqual([expect.objectContaining({ kind: "assets" })]);
    });
  });

  describe("changedLines", () => {
    it("trims the shared lines at both ends", () => {
      expect(changedLines("a\nb\nc\nd", "a\nx\ny\nd")).toEqual({ before: "b\nc", after: "x\ny" });
      expect(changedLines("a\nb", "a\nb\nc")).toEqual({ before: "", after: "c" });
      expect(changedLines("same", "same")).toEqual({ before: "", after: "" });
    });
  });

  describe("kitHref", () => {
    it("points nested pages back to the site root", () => {
      expect(kitHref("index.html", "site.css")).toBe("site.css");
      expect(kitHref("benslop/work/pax.html", "site.js")).toBe("../../site.js");
    });
  });

  describe("addKitAssets", () => {
    it("adds the kit after the last stylesheet", () => {
      expect(addKitAssets(page("", `<link rel="stylesheet" href="a.css">\n  <link rel="stylesheet" href="b.css">`), "x/y.html")).toContain(
        `  <link rel="stylesheet" href="b.css">\n  <link rel="stylesheet" href="../site.css">\n  <script src="../site.js" defer></script>\n</head>`,
      );
    });

    it("adds the kit before </head> when the page has no stylesheet", () => {
      expect(addKitAssets(page("", `<meta charset="utf-8">`))).toContain(`<meta charset="utf-8">\n<link rel="stylesheet" href="site.css">\n<script src="site.js" defer></script>\n</head>`);
      expect(addKitAssets(`<html><head><title>t</title></head><body></body></html>`)).toBe(
        `<html><head><title>t</title><link rel="stylesheet" href="site.css"><script src="site.js" defer></script></head><body></body></html>`,
      );
      expect(addKitAssets(`<html><head><link rel="stylesheet" href="a.css"></head></html>`)).toContain(`href="a.css"><link rel="stylesheet" href="site.css">`);
    });

    it("leaves pages that already link the kit", () => {
      const html = page("", `<link rel="stylesheet" href="../site.css">`);
      expect(addKitAssets(html)).toBe(html);
    });

    it("refuses pages without a head in the source", () => {
      expect(() => addKitAssets("<p>x</p>")).toThrow(SourceError);
    });
  });

  describe("dropLegacyCss", () => {
    it("removes local stylesheets but keeps the kit and remote fonts", () => {
      const html = page("", `<link rel="stylesheet" href="https://fonts.example/css">\n<link rel="stylesheet" href="classic.css">\n<link rel="stylesheet" href="site.css">`);
      expect(dropLegacyCss(html)).toBe(page("", `<link rel="stylesheet" href="https://fonts.example/css">\n<link rel="stylesheet" href="site.css">`));
      expect(dropLegacyCss(`<html><head><title>t</title><link rel="stylesheet" href="a.css"></head></html>`)).toBe(`<html><head><title>t</title></head></html>`);
    });
  });

  describe("convertClassicHeader", () => {
    it("marks the page's tab current when no item is active", () => {
      const html = page(`<header>\n  <a class="sitename" href="./">x</a>\n</header>\n<nav>\n  <ul>\n    <li><a href="./">home</a></li>\n    <li><a href="b.html">b</a></li>\n  </ul>\n</nav>`);
      expect(convertClassicHeader(html, tagId(html, "header"), "b.html")).toContain(`      <a href="./">home</a>\n      <a href="b.html" aria-current="page">b</a>\n    </nav>\n  </div>\n</header>`);
      expect(convertClassicHeader(html, tagId(html, "header"))).toContain(`<a href="./" aria-current="page">home</a>`);
    });

    it("refuses headers that are not classic", () => {
      const html = page(`<header><a href="./">x</a></header>\n<nav><ul><li><a href="./">home</a></li></ul></nav>`);
      expect(() => convertClassicHeader(html, tagId(html, "header"))).toThrow("not a classic header");
    });
  });

  describe("convertColumns", () => {
    it("wraps non-div children in cells and caps the grid at three columns", () => {
      const html = page(`<main>\n<section class="row"><div class="col"><img src="a" alt=""></div><p class="col">x</p></section>\n</main>`);
      expect(convertColumns(html, tagId(html, "section"))).toContain(
        `<section data-block="band"><div data-inner><div class="row" data-block="grid" data-cols="2"><div class="col" data-block="cell"><img src="a" alt=""></div><div data-block="cell"><p class="col">x</p></div></div></div></section>`,
      );
    });

    it("leaves columns it cannot express to the generic band", () => {
      const four = page(`<main>\n<section class="row">${`<div class="col"></div>`.repeat(4)}</section>\n</main>`);
      expect(adoptPlan(four).map((step) => step.kind)).toEqual(["assets", "band"]);
    });
  });

  describe("convertBand", () => {
    it("gives body headers and footers their role and nested ones none", () => {
      const html = page(`<main>\n<article>\n  <header>\n    <h1>x</h1>\n  </header>\n</article>\n</main>`);
      const band = convertBand(html, tagId(html, "article"));
      expect(band).toContain(`<article data-block="band">\n  <div data-inner>\n  <header>`);
      expect(adoptPlan(page(`<header></header>`)).map((step) => step.description)).toEqual(["link the kit's site.css and site.js", "header → header band"]);
    });

    it("lays out a body header or footer holding two or three blocks side by side", () => {
      const html = page(`<header>\n  <a href="./">name</a>\n  <nav><a href="./">a</a></nav>\n</header>\n<footer><span>a</span><span>b</span><span>c</span><span>d</span></footer>`);
      expect(convertBand(html, tagId(html, "header"))).toContain(`<header data-block="band" data-role="header" data-layout="split">`);
      expect(convertBand(html, tagId(html, "footer"))).toContain(`<footer data-block="band" data-role="footer"><div data-inner>`);
    });

    it("refuses elements without a closing tag in the source", () => {
      const html = `<html><head></head><body><section>x</body></html>`;
      expect(() => convertBand(html, tagId(html, "section"))).toThrow("<section> has no closing tag");
    });
  });

  describe("convertLoose", () => {
    it("wraps a run of loose elements in one band", () => {
      const html = page(`<main>\n<p>a</p>\n<nav class="pager"><a href="x">x</a></nav>\n<hr>\n</main>`);
      expect(convertLoose(html, tagId(html, "p"))).toContain(`<main>\n<section data-block="band">\n<div data-inner>\n<p>a</p>\n<nav class="pager"><a href="x">x</a></nav>\n</div>\n</section>\n<hr>`);
    });
  });

  describe("unwrapContainer", () => {
    it("removes the wrapper tags and keeps the children", () => {
      const html = page(`<div data-inner>\n<div class="media">\n  <img src="a" alt="">\n</div>\n</div>`);
      expect(unwrapContainer(html, idOf(html, (_, attrs) => attrs.class === "media"))).toContain(`<div data-inner>\n  <img src="a" alt="">\n</div>`);
      const inline = page(`<div data-inner><div class="stack"><img src="a" alt=""></div></div>`);
      expect(unwrapContainer(inline, idOf(inline, (_, attrs) => attrs.class === "stack"))).toContain(`<div data-inner><img src="a" alt=""></div>`);
    });
  });

  describe("convertGallery", () => {
    it("turns linked images into a gallery of image blocks with the declared columns", () => {
      const html = page(`<div data-inner>\n<div class="gallery cols-4"><a href="a.jpg"><img src="a.jpg" alt=""></a><img src="b.jpg" alt=""></div>\n</div>`);
      expect(convertGallery(html, idOf(html, (_, attrs) => attrs.class === "gallery cols-4"))).toContain(
        `<div class="gallery cols-4" data-block="gallery" data-cols="4" style="--cell-ratio: 4/3"><figure data-block="image"><a href="a.jpg"><img src="a.jpg" alt=""></a></figure><figure data-block="image"><img src="b.jpg" alt=""></figure></div>`,
      );
    });

    it("leaves the cell ratio off unclassed image runs and defaults to three columns", () => {
      const html = page(`<div data-inner>\n<div><img src="a" alt=""><img src="b" alt=""></div>\n</div>`);
      expect(convertGallery(html, tagId(html, "div", 1))).toContain(`<div data-block="gallery" data-cols="3"><figure data-block="image"><img src="a" alt=""></figure>`);
    });

    it("keeps the columns between two and four", () => {
      const one = page(`<div data-inner>\n<div class="cols-1"><img src="a" alt=""><img src="b" alt=""></div>\n</div>`);
      const six = page(`<div data-inner>\n<div class="cols-6"><img src="a" alt=""><img src="b" alt=""></div>\n</div>`);
      expect(convertGallery(one, tagId(one, "div", 1))).toContain(`data-cols="2"`);
      expect(convertGallery(six, tagId(six, "div", 1))).toContain(`data-cols="4"`);
    });

    it("adopts any number of images, inside cells too", () => {
      const images = `<a href="x.jpg"><img src="x.jpg" alt=""></a>`.repeat(12);
      const html = page(`<main>\n<section class="row"><div class="col media"><div class="gallery cols-3">${images}</div></div><div class="col"><p>x</p></div></section>\n</main>`);
      const { html: out, steps } = adoptPage(html);
      expect(steps.map((step) => step.description)).toContain("div.gallery.cols-3 → gallery of 12 images");
      expect(out.match(/<figure data-block="image">/g)!.length).toBe(12);
      expect(out).toContain(`<div class="col media" data-block="cell"><div class="gallery cols-3" data-block="gallery" data-cols="3"`);
      expect(invalidNesting(blockTree(out))).toEqual([]);
    });

    it("leaves a one-image wrapper raw", () => {
      const html = page(`<div data-inner>\n<div class="gallery"><a href="x.jpg"><img src="x.jpg" alt=""></a></div>\n</div>`);
      expect(adoptPlan(html).map((step) => step.kind)).toEqual(["assets"]);
    });
  });

  describe("convertEmbed", () => {
    it("marks a video wrapper with the watch URL and start time", () => {
      const html = page(`<div data-inner>\n<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/9gkfZCGkrGg?start=30"></iframe></div>\n</div>`);
      expect(convertEmbed(html, idOf(html, (_, attrs) => attrs.class === "video"))).toContain(
        `<div class="video" data-block="embed" data-src="https://www.youtube.com/watch?v=9gkfZCGkrGg&amp;t=30s" style="--ratio: 16/9">`,
      );
    });

    it("wraps a bare iframe and keeps other providers' URLs", () => {
      const html = page(`<div data-inner>\n<iframe src="https://w.soundcloud.com/player/?url=x"></iframe>\n<iframe src="https://soundcloud.com/a/b"></iframe>\n</div>`);
      expect(convertEmbed(html, tagId(html, "iframe", 1))).toContain(`<div data-block="embed" data-src="https://soundcloud.com/a/b" style="--ratio: 3/2"><iframe src="https://soundcloud.com/a/b"></iframe></div>`);
      expect(adoptPlan(html).map((step) => step.kind)).toEqual(["assets", "embed"]);
    });

    it("ignores iframes without a usable source", () => {
      const html = page(`<div data-inner>\n<iframe></iframe>\n<iframe src="ftp://x"></iframe>\n</div>`);
      expect(adoptPlan(html).map((step) => step.kind)).toEqual(["assets"]);
    });
  });

  describe("convertImage", () => {
    it("marks figures and wraps bare images", () => {
      const html = page(`<div data-block="cell">\n<figure><img src="a" alt=""><figcaption>c</figcaption></figure>\n<img src="b" alt="">\n</div>`);
      expect(convertImage(html, tagId(html, "figure"))).toContain(`<figure data-block="image"><img src="a" alt="">`);
      expect(convertImage(html, tagId(html, "img", 1))).toContain(`<figure data-block="image"><img src="b" alt=""></figure>`);
    });
  });

  describe("convertText", () => {
    it("wraps runs, marks text boxes and wraps inline elements", () => {
      const html = page(`<div data-inner>\n<h1>a</h1>\n<p>b</p>\n<div class="text">\n<p>c</p>\n</div>\n<a href="x">d</a>\n</div>`);
      expect(convertText(html, tagId(html, "h1"))).toContain(`<div data-inner>\n<div data-block="text">\n<h1>a</h1>\n<p>b</p>\n</div>\n<div class="text">`);
      expect(convertText(html, idOf(html, (_, attrs) => attrs.class === "text"))).toContain(`<div class="text" data-block="text">`);
      expect(convertText(html, tagId(html, "a"))).toContain(`<div data-block="text"><p><a href="x">d</a></p></div>`);
    });
  });

  describe("convertColumns styles", () => {
    it("keeps the legacy uneven columns as a --columns grid", () => {
      const html = page(`<main>\n<section class="row wide"><div class="col"></div><div class="col"></div></section>\n</main>`);
      expect(convertColumns(html, tagId(html, "section"))).toContain(`<div class="row wide" data-block="grid" data-cols="2" style="--columns: 3fr 2fr">`);
    });
  });

  describe("convertText tones", () => {
    it("splits a run where muted meta lines start and end", () => {
      const html = page(`<div data-inner>\n<h1>a</h1>\n<p class="meta">2022</p>\n<p class="meta quiet">x</p>\n<p>b</p>\n</div>`);
      const { html: out } = adoptPage(html);
      expect(out).toContain(`<div data-block="text"><h1>a</h1></div>\n<div data-block="text" data-tone="muted">\n<p class="meta">2022</p>\n<p class="meta quiet">x</p>\n</div>\n<div data-block="text"><p>b</p></div>`);
    });
  });

  describe("convertPager", () => {
    it("turns a previous / next nav into a two-cell grid that never stacks", () => {
      const html = page(`<div data-inner>\n<nav class="pager"><a href="a.html">← A</a><a href="b.html">B →</a></nav>\n</div>`);
      expect(convertPager(html, tagId(html, "nav"))).toContain(
        [
          `<div class="pager" data-block="grid" data-cols="2" data-stack="never">`,
          `  <div data-block="cell">`,
          `    <div data-block="text" data-tone="muted"><p><a href="a.html">← A</a></p></div>`,
          `  </div>`,
          `  <div data-block="cell" data-align="right">`,
          `    <div data-block="text" data-tone="muted"><p><a href="b.html">B →</a></p></div>`,
          `  </div>`,
          `</div>`,
        ].join("\n"),
      );
    });

    it("keeps an empty cell for a missing side and adopts only arrow navs", () => {
      const html = page(`<div data-inner>\n  <nav><span></span><a href="b.html">B →</a></nav>\n</div>`);
      const out = convertPager(html, tagId(html, "nav"));
      expect(out).toContain(`  <div data-block="grid" data-cols="2" data-stack="never">\n    <div data-block="cell">\n    </div>\n    <div data-block="cell" data-align="right">`);
      const plain = page(`<div data-inner>\n<nav><a href="a.html">A</a><a href="b.html">B</a></nav>\n</div>`);
      expect(adoptPlan(plain).map((step) => step.kind)).toEqual(["assets"]);
      const filled = page(`<div data-inner>\n<nav><span>x</span><a href="b.html">B →</a></nav>\n</div>`);
      expect(adoptPlan(filled).map((step) => step.kind)).toEqual(["assets"]);
    });
  });

  describe("lookOf", () => {
    it("names a look after its stylesheet, or its folder when the name is generic", () => {
      expect(lookOf("classic.css")).toBe("classic");
      expect(lookOf("benslop/style.css?v=2")).toBe("benslop");
      expect(lookOf("../Old Site/main.css")).toBe("old-site");
      expect(lookOf("style.css")).toBeNull();
    });
  });

  describe("pageLook", () => {
    it("reads the look of the page's last legacy stylesheet relative to the page", () => {
      expect(pageLook(page(`<p>x</p>`, `<link rel="stylesheet" href="../style.css">\n<link rel="stylesheet" href="../site.css">`), "benslop/work/a.html")).toBe("benslop");
      expect(pageLook(page(`<p>x</p>`, `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X">\n<link rel="stylesheet" href="classic.css">`))).toBe("classic");
    });

    it("has no look for marked, kit-only, redirect or bodiless pages", () => {
      expect(pageLook(page(`<p>x</p>`).replace("<body>", `<body data-theme="x">`))).toBeNull();
      expect(pageLook(page(`<p>x</p>`, `<link rel="stylesheet" href="site.css"><link rel="stylesheet" href="theme.css">`))).toBeNull();
      expect(pageLook(page(`<p>x</p>`, `<meta http-equiv="refresh" content="0; url=../"><link rel="stylesheet" href="a.css">`))).toBeNull();
      expect(pageLook(`<link rel="stylesheet" href="a.css">`)).toBeNull();
    });
  });

  describe("markLook", () => {
    it("sets the look on the body", () => {
      expect(markLook(page(`<p>x</p>`), "classic")).toContain(`<body data-theme="classic">`);
    });

    it("refuses pages without a body tag in the source", () => {
      expect(() => markLook(`<p>x</p>`, "classic")).toThrow("page has no <body>");
    });

    it("runs only when asked and after the other steps", () => {
      const html = page(`<main>\n<p>x</p>\n</main>`, `<link rel="stylesheet" href="classic.css">`);
      expect(adoptPlan(html).map((step) => step.kind)).not.toContain("look");
      const steps = adoptPlan(html, { steps: stepKinds });
      expect(steps.map((step) => step.kind).slice(-2)).toEqual(["look", "legacy-css"]);
      expect(steps.at(-2)!.description).toBe(`mark the page's look as "classic"`);
    });
  });

  describe("convertTabs", () => {
    it("marks the nav and the link to the current page", () => {
      const html = page(`<header data-block="band" data-role="header"><div data-inner><nav><a href="./">a</a><a href="b.html">b</a></nav></div></header>`);
      expect(convertTabs(html, tagId(html, "nav"), "b.html")).toContain(`<nav data-block="tabs"><a href="./">a</a><a href="b.html" aria-current="page">b</a></nav>`);
      expect(convertTabs(html, tagId(html, "nav"), "c.html")).toContain(`<nav data-block="tabs"><a href="./">a</a><a href="b.html">b</a></nav>`);
    });

    it("leaves navs outside the header band raw", () => {
      const html = page(`<main><section data-block="band"><div data-inner><nav><a href="./">a</a></nav></div></section></main>`);
      expect(adoptPlan(html).map((step) => step.kind)).toEqual(["assets"]);
      expect(adoptPlan(page(`<div data-inner><nav><a href="./">a</a></nav></div>`)).map((step) => step.kind)).toEqual(["assets"]);
    });
  });
});
