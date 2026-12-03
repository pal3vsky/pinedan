import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { SourceError } from "../../src/core/source.ts";
import type { S3Like } from "../../src/core/storage.ts";
import { kindOf, listMedia, references, routes } from "../../src/routes/media.ts";
import { png } from "../core/fixtures/media/images.ts";

const photo = await Bun.file(join(import.meta.dir, "../core/fixtures/media/photo.jpg")).bytes();

const env = {
  PINEDAN_S3_BUCKET: "media",
  PINEDAN_S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
  PINEDAN_S3_ACCESS_KEY_ID: "key",
  PINEDAN_S3_SECRET_ACCESS_KEY: "secret",
  PINEDAN_S3_PUBLIC_URL: "https://media.example.com",
};

let root: string;
let site: Site;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-media-"));
  await Bun.write(join(root, "index.html"), `<img src="images/home/a.jpg"><div style="background: url('images/bg.png')"></div>`);
  await Bun.write(
    join(root, "work/b.html"),
    `<img srcset="../images/home/a.jpg 1x, ../images/b%20c.png?v=2 2x"><a href="/images/home/a.jpg">x</a><img src="https://cdn.example.com/images/bg.png"><img src="../../outside.jpg">`,
  );
  await Bun.write(join(root, "images/home/a.jpg"), photo);
  await Bun.write(join(root, "images/bg.png"), png(10, 20));
  await Bun.write(join(root, "images/b c.png"), png(4, 4));
  await Bun.write(join(root, "images/unused.svg"), `<svg width="5" height="6"></svg>`);
  await Bun.write(join(root, "images/z.jpg"), "bad");
  site = new Site(root);
});

function form(file: Blob | string | null, name: string, page: string | null): Request {
  const body = new FormData();
  if (file !== null) body.set("file", file as Blob, name);
  if (page !== null) body.set("page", page);
  return new Request("http://x/__pinedan/api/upload", { method: "POST", body });
}

function post(url: string, body: unknown): Request {
  return new Request(`http://x${url}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
}

describe("media.ts", () => {
  describe("kindOf", () => {
    it.each([
      [new File([], "a.jpg", { type: "image/jpeg" }), "image"],
      [new File([], "IMG_1.HEIC"), "image"],
      [new File([], "clip.mov"), "video"],
      [new File([], "clip", { type: "video/mp4" }), "video"],
      [new File([], "score.pdf", { type: "application/pdf" }), "file"],
    ])("classifies %p as %p", (file, kind) => {
      expect(kindOf(file)).toBe(kind as "image" | "video" | "file");
    });
  });

  describe("references", () => {
    it("resolves src, srcset, href and url() against the page folder", async () => {
      const found = references(await site.read("work/b.html"), "work/b.html");
      expect([...found].sort()).toEqual(["images/b c.png", "images/home/a.jpg"]);
    });

    it("decodes entities and tolerates bad escapes", () => {
      expect([...references(`<a href="a.html?x=1&amp;y=2"></a><img src="%E0%A4%A.png">`, "index.html")]).toEqual(["a.html", "%E0%A4%A.png"]);
    });
  });

  describe("listMedia", () => {
    it("lists images with sizes and the pages that use them", async () => {
      expect(await listMedia(site)).toEqual([
        { path: "images/b c.png", bytes: png(4, 4).length, width: 4, height: 4, pages: ["work/b.html"] },
        { path: "images/bg.png", bytes: png(10, 20).length, width: 10, height: 20, pages: ["index.html"] },
        { path: "images/home/a.jpg", bytes: photo.length, width: 530, height: 800, pages: ["index.html", "work/b.html"] },
        { path: "images/unused.svg", bytes: 32, width: 5, height: 6, pages: [] },
        { path: "images/z.jpg", bytes: 3, width: null, height: null, pages: [] },
      ]);
    });
  });

  describe("routes", () => {
    const handlers = (options = {}) => routes(site, options);

    it("uploads an image into the page folder", async () => {
      const response = await handlers()["/__pinedan/api/upload"]!.POST!(form(new Blob([photo], { type: "image/jpeg" }), "Home Photo.jpg", "index.html"));
      expect(response.status).toBe(200);
      const body = (await response.json()) as { path: string; width: number; height: number; bytes: number };
      expect(body).toMatchObject({ path: "images/home/home-photo.jpg", width: 530, height: 800 });
      expect(Bun.file(join(root, body.path)).size).toBe(body.bytes);
    });

    it("never overwrites an existing image", async () => {
      const response = await handlers()["/__pinedan/api/upload"]!.POST!(form(new Blob([photo], { type: "image/jpeg" }), "a.jpg", "index.html"));
      expect(((await response.json()) as { path: string }).path).toBe("images/home/a-2.jpg");
      expect(await Bun.file(join(root, "images/home/a.jpg")).bytes()).toEqual(photo);
    });

    it("sends video to the bucket", async () => {
      const written: string[] = [];
      const client: S3Like = {
        write: async (path, data) => (written.push(path), data.length),
        delete: async () => {},
      };
      const response = await handlers({ env, client })["/__pinedan/api/upload"]!.POST!(form(new Blob(["mp4"], { type: "video/mp4" }), "Live Set.MP4", "work/b.html"));
      const body = (await response.json()) as { path: string; bytes: number };
      expect(written).toHaveLength(1);
      expect(written[0]).toMatch(/^media\/work-b\/live-set-[\da-f]{8}\.mp4$/);
      expect(body.path).toBe(`https://media.example.com/${written[0]}`);
      expect(body.bytes).toBe(3);
    });

    it("names untyped files without an extension", async () => {
      const written: string[] = [];
      const client: S3Like = { write: async (path) => (written.push(path), 0), delete: async () => {} };
      await handlers({ env, client })["/__pinedan/api/upload"]!.POST!(form(new Blob(["x"]), "README", "index.html"));
      expect(written[0]).toMatch(/^media\/home\/readme-[\da-f]{8}\.bin$/);
    });

    it("explains the bucket requirement for video without one", async () => {
      const response = await handlers({ env: {} })["/__pinedan/api/upload"]!.POST!(form(new Blob(["mp4"], { type: "video/mp4" }), "a.mp4", "index.html"));
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toContain("100 MB");
    });

    it("rejects uploads without a file or page", async () => {
      const upload = handlers()["/__pinedan/api/upload"]!.POST!;
      expect((await upload(form(null, "", "index.html"))).status).toBe(400);
      expect((await upload(form(new Blob([photo]), "a.jpg", null))).status).toBe(400);
    });

    it("rejects images it cannot decode", async () => {
      const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
      const response = await handlers()["/__pinedan/api/upload"]!.POST!(form(new Blob([broken], { type: "image/jpeg" }), "b.jpg", "index.html"));
      expect(response.status).toBe(400);
    });

    it("answers site errors with a conflict", async () => {
      const client: S3Like = { write: async () => { throw new SourceError("busy"); }, delete: async () => {} };
      const response = await handlers({ env, client })["/__pinedan/api/upload"]!.POST!(form(new Blob(["x"]), "a.pdf", "index.html"));
      expect(response.status).toBe(409);
    });

    it("resolves embeds into block markup", async () => {
      const fetch = async () => Response.json({ title: "Set" });
      const response = await handlers({ fetch })["/__pinedan/api/embed"]!.POST!(post("/__pinedan/api/embed", { url: "https://vimeo.com/1" }));
      const body = (await response.json()) as { embed: { title: string }; html: string };
      expect(body.embed.title).toBe("Set");
      expect(body.html).toContain(`<iframe src="https://player.vimeo.com/video/1" title="Set"`);
    });

    it("rejects embed requests without a URL", async () => {
      const embed = handlers()["/__pinedan/api/embed"]!.POST!;
      expect((await embed(post("/__pinedan/api/embed", {}))).status).toBe(400);
      expect((await embed(post("/__pinedan/api/embed", "{"))).status).toBe(400);
      expect((await embed(post("/__pinedan/api/embed", { url: "mailto:a@b.c" }))).status).toBe(400);
    });

    it("rethrows unexpected errors", async () => {
      const client: S3Like = { write: async () => { throw new Error("disk on fire"); }, delete: async () => {} };
      expect(handlers({ env, client })["/__pinedan/api/upload"]!.POST!(form(new Blob(["x"]), "a.pdf", "index.html"))).rejects.toThrow("disk on fire");
    });

    it("lists media", async () => {
      const response = await handlers()["/__pinedan/api/media"]!.GET!(new Request("http://x/__pinedan/api/media"));
      expect(((await response.json()) as unknown[]).length).toBe(5);
    });
  });
});
