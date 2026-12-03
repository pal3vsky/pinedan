import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { altFromName, dropTarget, embedOf, fallbackPlace, imageOf, isFlow, looksLikeUrl, placeFor, srcFor } from "../../../src/ui/media/drop.ts";

const window = new Window();
const document = window.document as unknown as Document;
document.body.setAttribute("data-pd", "1");
document.body.innerHTML = `
<main data-pd="2">
  <section data-pd="3" data-block="band"><div data-pd="4" data-inner id="inner">
    <div data-pd="5" data-block="text" id="text"><p data-pd="6" id="p">Hi <a data-pd="7" id="a" href="x">x</a></p></div>
    <figure data-pd="8" data-block="image" id="figure"><a data-pd="9" href="i.jpg"><img data-pd="10" id="kit-img" src="i.jpg"></a></figure>
    <div data-pd="11" data-block="grid" id="grid"><div data-pd="12" data-block="cell" id="cell"></div></div>
    <div data-pd="13" data-block="embed" id="embed"><iframe data-pd="14" id="frame" src="https://e"></iframe></div>
  </div></section>
  <section data-pd="15" class="row" id="legacy">
    <div data-pd="16" class="col media" id="media"><div data-pd="17" class="video" id="video"><iframe data-pd="18" src="https://v"></iframe></div>
      <div data-pd="19" class="gallery" id="gallery"><a data-pd="20" id="link" href="g.jpg"><img data-pd="21" id="legacy-img" src="g.jpg"></a></div></div>
    <div data-pd="22" class="col text" id="col"><p data-pd="23" id="lp">words</p></div>
  </section>
  <ul data-pd="24" id="list"><li data-pd="25" id="li">item</li></ul>
  <img id="loose" src="x.png">
</main>`;

const $ = (id: string) => document.getElementById(id)!;
const middles: Record<string, number> = { text: 10, figure: 30, grid: 50, embed: 70, lp: 100, video: 10, gallery: 20 };
const middle = (element: Element) => middles[element.id] ?? 0;

describe("drop.ts", () => {
  describe("isFlow", () => {
    it("accepts band inners and grid cells", () => {
      expect(isFlow($("inner"))).toBe(true);
      expect(isFlow($("cell"))).toBe(true);
    });

    it("accepts plain block containers of legacy pages", () => {
      expect(isFlow($("legacy"))).toBe(true);
      expect(isFlow($("col"))).toBe(true);
      expect(isFlow(document.querySelector("main"))).toBe(true);
    });

    it("rejects other blocks, text, lists, the body and unlocated elements", () => {
      for (const id of ["text", "figure", "grid", "embed", "p", "list"]) expect(isFlow($(id))).toBe(false);
      expect(isFlow(document.body)).toBe(false);
      expect(isFlow(null)).toBe(false);
      expect(isFlow(document.createElement("div"))).toBe(false);
    });

    it("rejects raw containers inside a leaf block", () => {
      const inside = document.createElement("div");
      inside.setAttribute("data-pd", "99");
      $("text").append(inside);
      expect(isFlow(inside)).toBe(false);
      inside.remove();
    });
  });

  describe("imageOf", () => {
    it("finds the image of an img, an image block or a lone linked image", () => {
      expect(imageOf($("kit-img"))!.id).toBe("kit-img");
      expect(imageOf($("figure"))!.id).toBe("kit-img");
      expect(imageOf($("link"))!.id).toBe("legacy-img");
    });

    it("ignores everything else", () => {
      expect(imageOf($("a"))).toBeNull();
      expect(imageOf($("gallery"))).toBeNull();
      expect(imageOf(null)).toBeNull();
    });
  });

  describe("embedOf", () => {
    it("finds kit embeds, legacy video wrappers and bare iframes", () => {
      expect(embedOf($("frame"))!.id).toBe("embed");
      expect(embedOf($("video"))!.id).toBe("video");
      expect(embedOf($("video").firstElementChild)!.tagName).toBe("IFRAME");
    });

    it("ignores everything else", () => {
      expect(embedOf($("p"))).toBeNull();
      expect(embedOf(null)).toBeNull();
    });
  });

  describe("dropTarget", () => {
    it("replaces an image dropped onto it", () => {
      expect(dropTarget($("kit-img"), 0, middle)).toEqual({ kind: "replace", image: $("kit-img") as HTMLImageElement });
    });

    it("inserts before or after the block under the pointer", () => {
      expect(dropTarget($("p"), 5, middle)).toEqual({ kind: "insert", place: { target: $("text"), position: "before" } });
      expect(dropTarget($("a"), 15, middle)).toEqual({ kind: "insert", place: { target: $("text"), position: "after" } });
    });

    it("places by height when dropped on a flow's own padding", () => {
      expect(dropTarget($("inner"), 40, middle)).toEqual({ kind: "insert", place: { target: $("grid"), position: "before" } });
      expect(dropTarget($("inner"), 90, middle)).toEqual({ kind: "insert", place: { target: $("embed"), position: "after" } });
    });

    it("appends into an empty cell", () => {
      expect(dropTarget($("cell"), 0, middle)).toEqual({ kind: "insert", place: { target: $("cell"), position: "append" } });
    });

    it("works inside legacy columns", () => {
      expect(dropTarget($("lp"), 120, middle)).toEqual({ kind: "insert", place: { target: $("lp"), position: "after" } });
    });

    it("gives up outside any flow", () => {
      expect(dropTarget(null, 0, middle)).toBeNull();
      expect(dropTarget(document.body, 0, middle)).toBeNull();
    });

    it("measures real boxes by default", () => {
      expect(dropTarget($("p"), 5)).toEqual({ kind: "insert", place: { target: $("text"), position: "after" } });
    });
  });

  describe("placeFor", () => {
    it("appends into a selected flow", () => {
      expect(placeFor($("cell"))).toEqual({ target: $("cell"), position: "append" });
    });

    it("goes after the selected block", () => {
      expect(placeFor($("p"))).toEqual({ target: $("text"), position: "after" });
      expect(placeFor($("legacy-img"))).toEqual({ target: $("link"), position: "after" });
    });

    it("needs a selection inside a flow", () => {
      expect(placeFor(null)).toBeNull();
      expect(placeFor(document.body)).toBeNull();
    });
  });

  describe("fallbackPlace", () => {
    it("appends to the last flow in main", () => {
      expect(fallbackPlace(document)).toEqual({ target: $("inner"), position: "append" });
    });

    it("uses main itself on legacy pages", () => {
      const legacy = new window.DOMParser().parseFromString(`<body><main data-pd="1"><p>x</p></main></body>`, "text/html") as unknown as Document;
      expect(fallbackPlace(legacy)!.target.tagName).toBe("MAIN");
    });

    it("finds nothing without main", () => {
      expect(fallbackPlace(new window.DOMParser().parseFromString("<p>x</p>", "text/html") as unknown as Document)).toBeNull();
    });
  });

  describe("srcFor", () => {
    it("is the site path for top-level pages", () => {
      expect(srcFor("index.html", "images/home/a.jpg")).toBe("images/home/a.jpg");
    });

    it("climbs out of folders", () => {
      expect(srcFor("benslop/work/pax.html", "images/pax/a b.jpg")).toBe("../../images/pax/a%20b.jpg");
    });

    it("shares common folders", () => {
      expect(srcFor("benslop/about.html", "benslop/img/a.png")).toBe("img/a.png");
    });

    it("keeps absolute URLs", () => {
      expect(srcFor("a/b.html", "https://cdn.example/x.jpg")).toBe("https://cdn.example/x.jpg");
    });
  });

  describe("altFromName", () => {
    it("turns a file name into words", () => {
      expect(altFromName("/tmp/Red_Square-2.png")).toBe("Red Square 2");
    });
  });

  describe("looksLikeUrl", () => {
    it("accepts web links", () => {
      expect(looksLikeUrl(" https://youtu.be/abc ")).toBe(true);
      expect(looksLikeUrl("www.example.com/page")).toBe(true);
    });

    it("rejects prose and bare words", () => {
      expect(looksLikeUrl("see https://x.com")).toBe(false);
      expect(looksLikeUrl("hello")).toBe(false);
      expect(looksLikeUrl("https://localhost")).toBe(false);
    });
  });
});
