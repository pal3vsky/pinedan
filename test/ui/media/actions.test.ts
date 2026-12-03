import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Window } from "happy-dom";
import { connectHost } from "../../../src/ui/host.ts";
import {
  changeEmbed,
  currentPlace,
  embedHtml,
  embedUrlOf,
  imageChanges,
  insertExistingImage,
  insertImages,
  insertLink,
  listMedia,
  plainUploadError,
  replaceImage,
  replaceWithUpload,
  setAlt,
  setImageLink,
  uploadFile,
  uploads,
} from "../../../src/ui/media/actions.ts";
import { select } from "../../../src/ui/selection.ts";

const document = new Window().document as unknown as Document;

type Call = { path: string; body: any };

const youtube = { kind: "iframe", provider: "youtube", url: "https://youtu.be/new", src: "https://www.youtube-nocookie.com/embed/new", title: "New", ratio: "16/9" };
const website = { kind: "link", provider: "website", url: "https://a.com/", src: "https://a.com/", title: "A", ratio: "" };

let calls: Call[] = [];
let said: { text: string; error: boolean }[] = [];
let reloads = 0;
let embedReply: object = youtube;
let failWith: string | null = null;
let xhrStatus = 200;
let page: Document;

class FakeRequest {
  upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  status = 0;
  response: unknown = null;
  responseType = "";
  open() {}
  send(form: FormData) {
    const file = form.get("file") as File;
    calls.push({ path: "upload", body: { name: file.name, page: form.get("page") } });
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    if (xhrStatus === 0) return this.onerror?.();
    this.status = xhrStatus;
    this.response = xhrStatus === 200 ? { path: `images/sound/${file.name}`, width: 1, height: 1, bytes: 1 } : { error: "x is not an image pinedan can read" };
    this.onload?.();
  }
}

function sitePage(html: string): Document {
  const window = new Window({ url: "http://localhost/sound.html" });
  const doc = window.document as unknown as Document;
  doc.documentElement.dataset.pdHash = "h1";
  doc.body.innerHTML = html;
  return doc;
}

beforeEach(() => {
  calls = [];
  said = [];
  reloads = 0;
  embedReply = youtube;
  failWith = null;
  xhrStatus = 200;
  select(null);
  (globalThis as any).XMLHttpRequest = FakeRequest;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const path = url.replace("/__pinedan/api/", "");
    const body = init?.body ? JSON.parse(init.body as string) : null;
    calls.push({ path, body });
    if (failWith) return Response.json({ error: failWith }, { status: 409 });
    if (path === "embed") return Response.json({ embed: embedReply });
    if (path === "media") return Response.json([{ path: "images/a.jpg", bytes: 1, width: 1, height: 1, pages: [] }]);
    return Response.json({ file: "sound.html", hash: "h2" });
  }) as typeof fetch;
  page = sitePage(`<main data-pd="5"><div data-pd="6" data-inner><div data-pd="7" data-block="text"><p data-pd="8">Hi</p></div>
<figure data-pd="9" data-block="image"><img data-pd="10" src="old.jpg" alt="old"></figure>
<figure data-pd="11" data-block="image"><a data-pd="12" href="https://x.com"><img data-pd="13" src="b.jpg"></a></figure>
<div data-pd="14" data-block="embed" data-src="https://youtu.be/old" style="--ratio: 4/3"><iframe data-pd="15" src="https://www.youtube-nocookie.com/embed/old"></iframe></div>
<div data-pd="16" class="video"><iframe data-pd="17" src="https://player.vimeo.com/video/1"></iframe></div>
<a data-pd="18" data-block="embed" data-kind="link" href="https://old.com">old</a></div></main>`);
  connectHost({
    frame: () => ({ contentDocument: page }) as unknown as HTMLIFrameElement,
    say: (text, error = false) => void said.push({ text, error }),
    reloadPage: () => void reloads++,
    changed: () => {},
  });
});

afterEach(() => connectHost({ frame: () => null }));

const $ = (selector: string) => page.querySelector<HTMLElement>(selector)!;
const png = (name: string) => new File([new Uint8Array([1])], name, { type: "image/png" });

function element<T extends HTMLElement>(html: string, selector: string): T {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  return holder.querySelector<T>(selector)!;
}

describe("actions.ts", () => {
  describe("plainUploadError", () => {
    it("explains unreadable images plainly", () => {
      expect(plainUploadError("x.txt is not an image pinedan can read (unknown)", "x.txt")).toBe("x.txt doesn't look like an image pinedan can read.");
    });

    it("passes other problems through", () => {
      expect(plainUploadError("disk full", "a.png")).toBe("Couldn't upload a.png: disk full");
    });
  });

  describe("embedHtml", () => {
    it("writes a kit iframe embed", () => {
      const html = embedHtml({ kind: "iframe", provider: "youtube", url: "https://youtu.be/x", src: "https://www.youtube-nocookie.com/embed/x", title: "Clip", ratio: "9/16" });
      expect(html).toStartWith('<div data-block="embed" data-src="https://youtu.be/x" style="--ratio: 9/16">');
      expect(html).toContain('<iframe src="https://www.youtube-nocookie.com/embed/x" title="Clip"');
    });

    it("defaults the ratio", () => {
      expect(embedHtml({ kind: "iframe", provider: "website", url: "u", src: "s", title: "t", ratio: "" })).toContain("--ratio: 16/9");
    });

    it("writes a link card for websites", () => {
      expect(embedHtml({ kind: "link", provider: "website", url: "https://a.com", src: "https://a.com", title: "A & B", ratio: "" })).toBe(
        '<a data-block="embed" data-kind="link" href="https://a.com">A &amp; B</a>',
      );
    });
  });

  describe("imageChanges", () => {
    it("changes the src and drops srcset", () => {
      const image = element<HTMLImageElement>(`<img data-pd="4" src="a.jpg" srcset="a2.jpg 2x">`, "img");
      expect(imageChanges(image, "b.jpg")).toEqual([
        { kind: "attribute", id: 4, name: "src", value: "b.jpg" },
        { kind: "attribute", id: 4, name: "srcset", value: null },
      ]);
    });

    it("updates a lightbox link that pointed at the old file", () => {
      const image = element<HTMLImageElement>(`<a data-pd="3" href="a.jpg"><img data-pd="4" src="a.jpg"></a>`, "img");
      expect(imageChanges(image, "b.jpg")).toEqual([
        { kind: "attribute", id: 4, name: "src", value: "b.jpg" },
        { kind: "attribute", id: 3, name: "href", value: "b.jpg" },
      ]);
    });

    it("leaves links to other places alone", () => {
      const image = element<HTMLImageElement>(`<a data-pd="3" href="page.html"><img data-pd="4" src="a.jpg"></a>`, "img");
      expect(imageChanges(image, "b.jpg")).toHaveLength(1);
    });
  });

  describe("embedUrlOf", () => {
    it("prefers the pasted URL, then the link, then the iframe", () => {
      expect(embedUrlOf(element(`<div data-src="https://youtu.be/x"><iframe src="s"></iframe></div>`, "div"))).toBe("https://youtu.be/x");
      expect(embedUrlOf(element(`<a href="https://a.com">a</a>`, "a"))).toBe("https://a.com");
      expect(embedUrlOf(element(`<div class="video"><iframe src="https://v"></iframe></div>`, "div"))).toBe("https://v");
      expect(embedUrlOf(element(`<iframe src="https://f"></iframe>`, "iframe"))).toBe("https://f");
      expect(embedUrlOf(element(`<span></span>`, "span"))).toBe("");
    });
  });
});

describe("actions.ts (with a page)", () => {
  describe("currentPlace", () => {
    it("goes after the selected block", () => {
      select($('[data-pd="7"]'));
      expect(currentPlace()).toEqual({ place: { target: $('[data-pd="7"]'), position: "after" }, fallback: false });
    });

    it("falls back to the end of the page", () => {
      expect(currentPlace()).toEqual({ place: { target: $("[data-inner]"), position: "append" }, fallback: true });
    });

    it("has no place before the page loads", () => {
      connectHost({ frame: () => null });
      expect(currentPlace()).toEqual({ place: null, fallback: true });
    });
  });

  describe("uploadFile", () => {
    it("reports progress and resolves with the stored path", async () => {
      const seen: number[] = [];
      const stop = uploads.subscribe((list) => list.forEach((upload) => seen.push(upload.progress)));
      expect((await uploadFile(png("a.png"), "sound.html")).path).toBe("images/sound/a.png");
      stop();
      expect(seen).toEqual([0, 0.5]);
      expect(uploads.value).toEqual([]);
    });

    it("explains a refused upload", async () => {
      xhrStatus = 400;
      await expect(uploadFile(png("x"), "sound.html")).rejects.toThrow("x doesn't look like an image pinedan can read.");
    });

    it("explains a lost connection", async () => {
      xhrStatus = 0;
      await expect(uploadFile(png("x"), "sound.html")).rejects.toThrow("Is pinedan still running?");
    });
  });

  describe("insertImages", () => {
    it("uploads and inserts image blocks at the place", async () => {
      await insertImages([png("one.png"), png("two.png"), new File(["x"], "notes.txt", { type: "text/plain" })], { target: $('[data-pd="7"]'), position: "after" });
      const insert = calls.find((call) => call.path === "structure")!.body;
      expect(insert).toEqual({
        file: "sound.html",
        hash: "h1",
        op: {
          kind: "insert",
          target: 7,
          position: "after",
          html: `<figure data-block="image"><img src="images/sound/one.png" alt="one" loading="lazy"></figure>\n<figure data-block="image"><img src="images/sound/two.png" alt="two" loading="lazy"></figure>`,
        },
      });
      expect(reloads).toBe(1);
      expect(said.at(-1)).toEqual({ text: "2 images added", error: false });
    });

    it("says where a fallback insert went", async () => {
      await insertImages([png("one.png")], { target: $("[data-inner]"), position: "append" }, true);
      expect(said.at(-1)!.text).toBe("Added at the end of the page");
    });

    it("refuses files that are not images", async () => {
      expect(await insertImages([new File(["x"], "clip.mp4", { type: "video/mp4" })], null)).toBeNull();
      expect(said.at(-1)).toEqual({ text: "Only images can be added here. For a video, paste its link instead.", error: true });
    });

    it("needs a place", async () => {
      await insertImages([png("one.png")], null);
      expect(said.at(-1)!.text).toContain("Couldn't find a spot");
    });

    it("needs a loaded page", async () => {
      connectHost({ frame: () => null });
      await insertImages([png("one.png")], { target: $("[data-inner]"), position: "append" });
      expect(said.at(-1)!.text).toBe("The page is still loading. Try again in a moment.");
    });
  });

  describe("insertExistingImage", () => {
    it("inserts an image already on the site", async () => {
      await insertExistingImage("images/pax/a-b.jpg", { target: $("[data-inner]"), position: "append" });
      expect(calls[0]!.body.op.html).toBe(`<figure data-block="image"><img src="images/pax/a-b.jpg" alt="a b" loading="lazy"></figure>`);
      expect(said.at(-1)!.text).toBe("Image added");
    });

    it("mentions the fallback", async () => {
      await insertExistingImage("images/a.jpg", { target: $("[data-inner]"), position: "append" }, true);
      expect(said.at(-1)!.text).toBe("Added at the end of the page");
    });
  });

  describe("insertLink", () => {
    it("resolves the link and inserts a video", async () => {
      await insertLink(" https://youtu.be/new ", { target: $("[data-inner]"), position: "append" });
      expect(calls[0]).toEqual({ path: "embed", body: { url: "https://youtu.be/new" } });
      expect(calls[1]!.body.op.html).toContain('data-src="https://youtu.be/new"');
      expect(said.at(-1)!.text).toBe("Video added");
    });

    it("inserts a link card for websites", async () => {
      embedReply = website;
      await insertLink("a.com", { target: $("[data-inner]"), position: "append" }, false);
      expect(said.at(-1)!.text).toBe("Link added");
      await insertLink("a.com", { target: $("[data-inner]"), position: "append" }, true);
      expect(said.at(-1)!.text).toBe("Added at the end of the page");
    });

    it("shows the server's error", async () => {
      failWith = "not a URL: x";
      await insertLink("x", { target: $("[data-inner]"), position: "append" });
      expect(said.at(-1)).toEqual({ text: "not a URL: x", error: true });
    });
  });

  describe("replaceImage", () => {
    it("saves the new src and updates the page in place", async () => {
      const image = $('[data-pd="10"]') as HTMLImageElement;
      await replaceImage(image, "images/sound/new.png");
      expect(calls[0]!.body).toEqual({ file: "sound.html", hash: "h1", changes: [{ kind: "attribute", id: 10, name: "src", value: "images/sound/new.png" }] });
      expect(image.getAttribute("src")).toBe("images/sound/new.png");
      expect(page.documentElement.dataset.pdHash).toBe("h2");
    });

    it("moves a lightbox link along with the image", async () => {
      page.body.insertAdjacentHTML("beforeend", `<a data-pd="30" href="g.jpg"><img data-pd="31" src="g.jpg"></a>`);
      await replaceImage($('[data-pd="31"]') as HTMLImageElement, "images/h.jpg");
      expect($('[data-pd="30"]').getAttribute("href")).toBe("images/h.jpg");
    });
  });

  describe("replaceWithUpload", () => {
    it("uploads then swaps the image", async () => {
      await replaceWithUpload($('[data-pd="10"]') as HTMLImageElement, png("fresh.png"));
      expect($('[data-pd="10"]').getAttribute("src")).toBe("images/sound/fresh.png");
    });
  });

  describe("setAlt", () => {
    it("saves a changed description", async () => {
      await setAlt($('[data-pd="10"]') as HTMLImageElement, "new words");
      expect(calls[0]!.body.changes).toEqual([{ kind: "attribute", id: 10, name: "alt", value: "new words" }]);
      expect(said.at(-1)!.text).toBe("Description saved");
    });

    it("skips an unchanged description", async () => {
      expect(await setAlt($('[data-pd="10"]') as HTMLImageElement, "old")).toBeNull();
      expect(calls).toEqual([]);
    });
  });

  describe("setImageLink", () => {
    it("changes an existing link", async () => {
      await setImageLink($('[data-pd="13"]') as HTMLImageElement, "https://y.com");
      expect(calls[0]!.body.changes).toEqual([{ kind: "attribute", id: 12, name: "href", value: "https://y.com" }]);
      expect($('[data-pd="12"]').getAttribute("href")).toBe("https://y.com");
    });

    it("does nothing when nothing changed", async () => {
      await setImageLink($('[data-pd="13"]') as HTMLImageElement, "https://x.com");
      await setImageLink($('[data-pd="10"]') as HTMLImageElement, " ");
      expect(calls).toEqual([]);
    });

    it("wraps an unlinked image", async () => {
      await setImageLink($('[data-pd="10"]') as HTMLImageElement, `https://z.com/?a=1&b="2"`);
      expect(calls[0]!.body.op).toEqual({ kind: "wrap", ids: [10], open: '<a href="https://z.com/?a=1&amp;b=&quot;2&quot;">', close: "</a>" });
      expect(said.at(-1)!.text).toBe("Link saved");
      expect(reloads).toBe(1);
    });

    it("unwraps when the link is cleared", async () => {
      await setImageLink($('[data-pd="13"]') as HTMLImageElement, "");
      expect(calls[0]!.body.op).toEqual({ kind: "unwrap", id: 12 });
      expect(said.at(-1)!.text).toBe("Link removed");
    });
  });

  describe("changeEmbed", () => {
    it("rewrites a kit video in place", async () => {
      await changeEmbed($('[data-pd="14"]'), "https://youtu.be/new");
      expect(calls[1]!.body.changes).toEqual([
        { kind: "attribute", id: 15, name: "src", value: youtube.src },
        { kind: "attribute", id: 15, name: "title", value: "New" },
        { kind: "attribute", id: 14, name: "data-src", value: youtube.url },
        { kind: "attribute", id: 14, name: "style", value: "--ratio: 16/9" },
      ]);
      expect(reloads).toBe(1);
    });

    it("adds a ratio when the block has none", async () => {
      $('[data-pd="14"]').setAttribute("style", "color: red");
      await changeEmbed($('[data-pd="14"]'), "https://youtu.be/new");
      expect(calls[1]!.body.changes.at(-1).value).toBe("--ratio: 16/9; color: red");
    });

    it("rewrites only the iframe of a legacy video", async () => {
      await changeEmbed($('[data-pd="16"]'), "https://youtu.be/new");
      expect(calls[1]!.body.changes.map((change: { id: number }) => change.id)).toEqual([17, 17]);
    });

    it("changes a link card's address", async () => {
      embedReply = website;
      await changeEmbed($('[data-pd="18"]'), "a.com");
      expect(calls[1]!.body.changes).toEqual([{ kind: "attribute", id: 18, name: "href", value: "https://a.com/" }]);
      expect($('[data-pd="18"]').getAttribute("href")).toBe("https://a.com/");
    });

    it("swaps the block when the kind changes", async () => {
      embedReply = website;
      await changeEmbed($('[data-pd="14"]'), "a.com");
      expect(calls[1]!.body.op).toEqual({ kind: "insert", target: 14, position: "after", html: embedHtml(website as any) });
      expect(calls[2]!.body).toEqual({ file: "sound.html", hash: "h2", op: { kind: "remove", id: 14 } });
      expect(said.at(-1)!.text).toBe("Embed changed");
    });

    it("ignores an empty or unchanged link", async () => {
      await changeEmbed($('[data-pd="14"]'), " ");
      await changeEmbed($('[data-pd="14"]'), "https://youtu.be/old");
      expect(calls).toEqual([]);
    });
  });

  describe("listMedia", () => {
    it("fetches the site's images", async () => {
      expect((await listMedia())[0]!.path).toBe("images/a.jpg");
    });
  });
});
