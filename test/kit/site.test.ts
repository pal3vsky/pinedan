import { describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { siteJsPath } from "../../src/kit/templates.ts";

const script = await Bun.file(siteJsPath).text();

function load(body: string, htmlAttributes = "") {
  const window = new Window({ url: "https://site.test/work/" });
  const document = window.document as unknown as Document;
  document.write(`<!doctype html><html${htmlAttributes}><body>${body}</body></html>`);
  new Function("document", script)(document);
  const dialog = () => document.querySelector<HTMLDialogElement>(`dialog[data-kit="lightbox"]`);
  const part = (name: string) => dialog()!.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
  const img = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const key = (target: EventTarget, name: string) =>
    target.dispatchEvent(new window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }) as unknown as Event);
  const click = (target: HTMLElement, init: Record<string, unknown> = {}) =>
    target.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, ...init }) as unknown as Event);
  const touch = (type: string, x: number, y: number) => {
    const event = new window.Event(type, { bubbles: true }) as unknown as Record<string, unknown>;
    event[type === "touchstart" ? "touches" : "changedTouches"] = [{ clientX: x, clientY: y }];
    dialog()!.dispatchEvent(event as unknown as Event);
  };
  const state = () => ({ count: part("count").textContent, src: part("view").getAttribute("src"), caption: part("caption").textContent });
  return { window, document, dialog, part, img, key, click, touch, state };
}

const figure = (name: string, extra = "") => `<figure data-block="image"${extra}><img src="${name}.jpg" alt="${name}"></figure>`;

const blocks = `
<section data-block="band">
  <div data-inner>
    ${figure("solo")}
    <div data-block="grid" data-cols="3">
      <div data-block="cell">${figure("a")}</div>
      <div data-block="cell"><figure data-block="image"><a href="b-full.jpg"><img src="b.jpg" alt="b"></a><figcaption>Bee</figcaption></figure></div>
      <div data-block="cell">${figure("c")}</div>
      <div data-block="cell" data-lightbox="off">${figure("off")}</div>
      <div data-block="cell"><figure data-block="image"><a href="page.html"><img id="paged" src="p.jpg" alt="p"></a></figure></div>
    </div>
  </div>
</section>
<section data-block="band"><div data-inner>${figure("other")}</div></section>`;

const galleries = `
<section data-block="band">
  <div data-inner>
    ${figure("loose")}
    <div data-block="gallery" data-cols="4">${figure("g1")}${figure("g2")}${figure("g3")}</div>
    <div data-block="grid" data-cols="2">
      <div data-block="cell">
        ${figure("cell")}
        <div data-block="gallery" data-cols="2"><figure data-block="image"><a href="h1-full.jpg"><img src="h1.jpg" alt="h1"></a></figure>${figure("h2")}</div>
      </div>
      <div data-block="cell">${figure("cell2")}</div>
    </div>
  </div>
</section>`;

const legacy = `
<article class="work">
  <a href="x.html"><img id="thumb" src="t.jpg" alt="t"></a>
  <div class="media"><div class="grid">
    <a href="one.jpg"><img src="one-small.jpg" alt="PAX"></a>
    <a href="two.JPEG?v=2"><img src="two-small.jpg" alt="PAX"></a>
  </div></div>
  <a href="loose.png"><img src="loose-small.png" alt="loose"></a>
</article>`;

describe("site.js", () => {
  describe("lightbox sets", () => {
    it("groups images in the same grid and skips opted-out and page-linked images", () => {
      const { img, click, state } = load(blocks);
      click(img(`img[alt="b"]`));
      expect(state()).toEqual({ count: "2 / 3", src: "https://site.test/work/b-full.jpg", caption: "Bee" });
    });

    it("groups loose block images by band", () => {
      const { img, click, state, dialog } = load(blocks);
      click(img(`img[alt="solo"]`));
      expect(state()).toEqual({ count: "1 / 1", src: "https://site.test/work/solo.jpg", caption: "solo" });
      expect(dialog()!.hasAttribute("data-single")).toBe(true);
    });

    it("groups gallery images by their gallery, even inside a grid cell", () => {
      const { img, click, state, part } = load(galleries);
      click(img(`img[alt="g2"]`));
      expect(state().count).toBe("2 / 3");
      click(part("close"));
      click(img(`img[alt="h1"]`));
      expect(state()).toEqual({ count: "1 / 2", src: "https://site.test/work/h1-full.jpg", caption: "h1" });
    });

    it("keeps galleries out of the grid and band sets around them", () => {
      const { img, click, state, part } = load(galleries);
      click(img(`img[alt="cell2"]`));
      expect(state().count).toBe("2 / 2");
      click(part("close"));
      click(img(`img[alt="loose"]`));
      expect(state().count).toBe("1 / 1");
    });

    it("groups legacy linked images by their nearest grid", () => {
      const { img, click, state } = load(legacy);
      click(img(`img[alt="PAX"]`));
      expect(state().count).toBe("1 / 2");
      expect(state().src).toBe("https://site.test/work/one.jpg");
    });

    it("falls back to the closest article for loose legacy images", () => {
      const { img, click, state } = load(legacy);
      click(img(`img[alt="loose"]`));
      expect(state().count).toBe("1 / 1");
    });

    it("leaves non-image links and opted-out images alone", () => {
      const { img, click, dialog } = load(blocks + legacy);
      expect(click(img("#paged"))).toBe(true);
      expect(click(img("#thumb"))).toBe(true);
      expect(click(img(`img[alt="off"]`))).toBe(true);
      expect(dialog()).toBeNull();
    });

    it("ignores modified clicks so links open in a new tab", () => {
      const { img, click, dialog } = load(legacy);
      expect(click(img(`img[alt="PAX"]`), { metaKey: true })).toBe(true);
      expect(dialog()).toBeNull();
    });

    it("does nothing inside the pinedan editor", () => {
      const { img, click, dialog } = load(blocks, ` data-pd-hash="x"`);
      click(img(`img[alt="a"]`));
      expect(dialog()).toBeNull();
      expect(img(`img[alt="a"]`).hasAttribute("tabindex")).toBe(false);
    });
  });

  describe("lightbox navigation", () => {
    it("steps with arrow keys and wraps at both ends", () => {
      const { img, click, key, dialog, state } = load(blocks);
      click(img(`img[alt="c"]`));
      expect(state().count).toBe("3 / 3");
      key(dialog()!, "ArrowRight");
      expect(state().count).toBe("1 / 3");
      key(dialog()!, "ArrowLeft");
      key(dialog()!, "ArrowLeft");
      expect(state().count).toBe("2 / 3");
      key(dialog()!, "x");
      expect(state().count).toBe("2 / 3");
    });

    it("steps with the on-screen buttons", () => {
      const { img, click, part, state } = load(blocks);
      click(img(`img[alt="a"]`));
      click(part("next"));
      expect(state().count).toBe("2 / 3");
      click(part("prev"));
      click(part("prev"));
      expect(state().count).toBe("3 / 3");
    });

    it("steps on horizontal swipes only", () => {
      const { img, click, touch, state } = load(blocks);
      click(img(`img[alt="a"]`));
      touch("touchstart", 300, 100);
      touch("touchend", 100, 110);
      expect(state().count).toBe("2 / 3");
      touch("touchstart", 100, 100);
      touch("touchend", 300, 100);
      expect(state().count).toBe("1 / 3");
      touch("touchstart", 100, 100);
      touch("touchend", 160, 400);
      expect(state().count).toBe("1 / 3");
    });

    it("opens focusable figure images with Enter or Space", () => {
      const { img, key, dialog, state } = load(blocks);
      expect(img(`img[alt="a"]`).getAttribute("tabindex")).toBe("0");
      key(img(`img[alt="a"]`), "Enter");
      expect(dialog()!.open).toBe(true);
      key(img(`img[alt="c"]`), " ");
      expect(state().count).toBe("3 / 3");
    });

    it("ignores other keys and keys on non-images", () => {
      const { img, key, dialog, document } = load(blocks);
      key(img(`img[alt="a"]`), "a");
      key(document.body, "Enter");
      expect(dialog()).toBeNull();
    });
  });

  describe("lightbox closing", () => {
    it("closes from the close button and returns focus to the clicked image", () => {
      const { img, click, part, dialog, document } = load(blocks);
      click(img(`img[alt="a"]`));
      click(part("next"));
      click(part("close"));
      expect(dialog()!.open).toBe(false);
      expect(document.activeElement).toBe(img(`img[alt="a"]`) as never);
    });

    it("closes on a backdrop click and focuses the link of a linked image", () => {
      const { img, click, dialog, part, document } = load(legacy);
      click(img(`img[alt="PAX"]`));
      click(part("view"));
      expect(dialog()!.open).toBe(true);
      click(dialog()!);
      expect(dialog()!.open).toBe(false);
      expect(document.activeElement).toBe(img(`a[href="one.jpg"]`) as never);
    });

    it("reuses one dialog across openings", () => {
      const { img, click, part, document } = load(blocks);
      click(img(`img[alt="a"]`));
      click(part("close"));
      click(img(`img[alt="other"]`));
      expect(document.querySelectorAll("dialog").length).toBe(1);
    });
  });
});
