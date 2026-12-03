import { beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MediaError,
  hasAlpha,
  ingestImage,
  isSvg,
  pageSlug,
  slugify,
  stem,
  svgSize,
  uniquePath,
} from "../../src/core/media.ts";
import { latin1, png, withOrientation } from "./fixtures/media/images.ts";

const photoPath = join(import.meta.dir, "fixtures/media/photo.jpg");
const gif = Uint8Array.fromBase64("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
const svg = new TextEncoder().encode(`<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" width="120px" height="40"><rect/></svg>`);

let photo: Uint8Array<ArrayBuffer>;
let heic: Uint8Array | null = null;

beforeAll(async () => {
  photo = await Bun.file(photoPath).bytes();
  if (!Bun.which("sips")) return;
  const out = join(await mkdtemp(join(tmpdir(), "pinedan-heic-")), "photo.heic");
  const result = await Bun.$`sips -s format heic ${photoPath} --out ${out}`.quiet().nothrow();
  if (result.exitCode === 0) heic = await Bun.file(out).bytes();
});

describe("media.ts", () => {
  describe("slugify", () => {
    it("lowercases, strips accents and joins words with dashes", () => {
      expect(slugify("  Été à Montréal (Final) ")).toBe("ete-a-montreal-final");
    });

    it("caps the length without a trailing dash", () => {
      expect(slugify(`${"a".repeat(59)} bcd`)).toBe("a".repeat(59));
    });

    it("falls back when nothing is left", () => {
      expect(slugify("!!!")).toBe("image");
      expect(slugify("", "file")).toBe("file");
    });
  });

  describe("pageSlug", () => {
    it.each([
      ["back-on-the-train.html", "back-on-the-train"],
      ["index.html", "home"],
      ["/work/index.html", "work"],
      ["work\\Photo & Video.htm", "work-photo-video"],
    ])("maps %s to %s", (page, slug) => {
      expect(pageSlug(page)).toBe(slug);
    });
  });

  describe("stem", () => {
    it("drops folders and the extension", () => {
      expect(stem("C:\\Users\\dan\\IMG_0001.HEIC")).toBe("IMG_0001");
      expect(stem("a/b/photo.final.jpg")).toBe("photo.final");
    });
  });

  describe("uniquePath", () => {
    it("adds -2, -3 until the path is free", async () => {
      const taken = new Set(["images/a/x.jpg", "images/a/x-2.jpg"]);
      expect(await uniquePath("images/a", "x", "jpg", async (path) => taken.has(path))).toBe("images/a/x-3.jpg");
    });
  });

  describe("isSvg", () => {
    it("recognises SVG with a prolog, comments and doctype", () => {
      expect(isSvg(svg)).toBe(true);
      expect(isSvg(new TextEncoder().encode(`\uFEFF<!DOCTYPE svg PUBLIC "x">\n<svg>`))).toBe(true);
    });

    it("rejects other files", () => {
      expect(isSvg(photo)).toBe(false);
      expect(isSvg(new TextEncoder().encode("<html><svg></svg></html>"))).toBe(false);
    });
  });

  describe("svgSize", () => {
    it("reads width and height attributes", () => {
      expect(svgSize(svg)).toEqual({ width: 120, height: 40 });
    });

    it("falls back to the viewBox", () => {
      expect(svgSize(new TextEncoder().encode(`<svg viewBox="0 0 24.5 12">`))).toEqual({ width: 25, height: 12 });
    });

    it("returns zero when the size is unknown", () => {
      expect(svgSize(new TextEncoder().encode(`<svg width="100%">`))).toEqual({ width: 0, height: 0 });
    });
  });

  describe("hasAlpha", () => {
    it("detects PNG alpha channels", () => {
      expect(hasAlpha(png(4, 4, { alpha: true }))).toBe(true);
      expect(hasAlpha(png(4, 4))).toBe(false);
    });

    it("detects PNG transparency chunks", () => {
      expect(hasAlpha(png(4, 4, { transparency: true }))).toBe(true);
    });

    it("stops at a truncated PNG", () => {
      expect(hasAlpha(png(4, 4).subarray(0, 40))).toBe(false);
    });

    it("reads WebP alpha flags", () => {
      const webp = (chunk: string, flagOffset: number, flag: number) => {
        const bytes = new Uint8Array(30);
        bytes.set(new TextEncoder().encode(`RIFF\0\0\0\0WEBP${chunk}`));
        bytes[flagOffset] = flag;
        return bytes;
      };
      expect(hasAlpha(webp("VP8X", 20, 0x10))).toBe(true);
      expect(hasAlpha(webp("VP8X", 20, 0))).toBe(false);
      expect(hasAlpha(webp("VP8L", 24, 0x10))).toBe(true);
      expect(hasAlpha(webp("VP8 ", 20, 0x10))).toBe(false);
    });

    it("says no for JPEG", () => {
      expect(hasAlpha(photo)).toBe(false);
    });
  });

  describe("ingestImage", () => {
    it("re-encodes a real JPEG into the page folder", async () => {
      const image = await ingestImage(photo, { name: "Train Ride.JPG", page: "back-on-the-train.html" });
      expect(image.path).toBe("images/back-on-the-train/train-ride.jpg");
      expect(image.type).toBe("image/jpeg");
      expect([image.width, image.height]).toEqual([530, 800]);
      expect(Array.from(image.bytes.subarray(0, 3))).toEqual([0xff, 0xd8, 0xff]);
      expect(image.bytes.length).toBeLessThan(photo.length);
    });

    it("shrinks large images to 2000px on the long edge", async () => {
      const image = await ingestImage(png(3000, 1200), { name: "wide.png", page: "index.html" });
      expect(image.path).toBe("images/home/wide.jpg");
      expect([image.width, image.height]).toEqual([2000, 800]);
      expect(await new Bun.Image(image.bytes).metadata()).toEqual({ width: 2000, height: 800, format: "jpeg" });
    });

    it("keeps PNG for images with alpha", async () => {
      const image = await ingestImage(png(2400, 2400, { alpha: true }), { name: "logo.png", page: "about.html" });
      expect(image.path).toBe("images/about/logo.png");
      expect(image.type).toBe("image/png");
      expect([image.width, image.height]).toEqual([2000, 2000]);
      expect(hasAlpha(image.bytes)).toBe(true);
    });

    it("applies EXIF rotation and strips the metadata", async () => {
      const jpeg = await new Bun.Image(png(400, 200)).jpeg().bytes();
      const rotated = withOrientation(jpeg, 6);
      expect(latin1(rotated)).toContain("Exif");
      const image = await ingestImage(rotated, { name: "portrait.jpg", page: "a.html" });
      expect([image.width, image.height]).toEqual([200, 400]);
      expect(latin1(image.bytes)).not.toContain("Exif");
      expect(latin1(image.bytes)).not.toContain("Canon");
    });

    it("keeps GIFs as they are", async () => {
      const image = await ingestImage(gif, { name: "spin.gif", page: "a.html" });
      expect(image).toEqual({ path: "images/a/spin.gif", width: 1, height: 1, bytes: gif, type: "image/gif" });
    });

    it("keeps SVGs as they are", async () => {
      const image = await ingestImage(svg, { name: "Logo.svg", page: "a.html" });
      expect(image).toEqual({ path: "images/a/logo.svg", width: 120, height: 40, bytes: svg, type: "image/svg+xml" });
    });

    it("numbers the file when the name is taken", async () => {
      const taken = async (path: string) => path === "images/a/photo.jpg";
      expect((await ingestImage(photo, { name: "photo.jpeg", page: "a.html", taken })).path).toBe("images/a/photo-2.jpg");
      const svgTaken = async (path: string) => path === "images/a/logo.svg";
      expect((await ingestImage(svg, { name: "logo.svg", page: "a.html", taken: svgTaken })).path).toBe("images/a/logo-2.svg");
    });

    it("refuses files that are not images", async () => {
      expect(ingestImage(new TextEncoder().encode("hello"), { name: "notes.txt", page: "a.html" })).rejects.toThrow(MediaError);
    });

    it("leaves the caller's bytes untouched", async () => {
      const copy = photo.slice();
      await ingestImage(copy, { name: "x.jpg", page: "a.html" });
      expect(copy).toEqual(photo);
    });

    it("converts HEIC photos to JPEG", async () => {
      if (!heic) return console.warn("skipped: sips could not produce HEIC on this machine");
      const image = await ingestImage(heic, { name: "IMG_0042.HEIC", page: "a.html" });
      expect(image.path).toBe("images/a/img-0042.jpg");
      expect(image.type).toBe("image/jpeg");
      expect([image.width, image.height]).toEqual([530, 800]);
    });
  });
});
