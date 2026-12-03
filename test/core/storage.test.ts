import { beforeEach, describe, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SourceError } from "../../src/core/source.ts";
import {
  LocalStorage,
  S3Storage,
  StorageError,
  bucketHelp,
  s3ConfigFromEnv,
  storageFor,
  type S3Config,
  type S3Like,
  type Storage,
} from "../../src/core/storage.ts";

const env = {
  PINEDAN_S3_BUCKET: "media",
  PINEDAN_S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com",
  PINEDAN_S3_ACCESS_KEY_ID: "key",
  PINEDAN_S3_SECRET_ACCESS_KEY: "secret",
  PINEDAN_S3_PUBLIC_URL: "https://media.example.com/",
};

const config: S3Config = {
  bucket: "media",
  endpoint: "https://acct.r2.cloudflarestorage.com",
  accessKeyId: "key",
  secretAccessKey: "secret",
  publicBaseUrl: "https://media.example.com/",
};

function fakeClient() {
  const objects = new Map<string, { data: Uint8Array; type: string }>();
  const client: S3Like = {
    async write(path, data, options) {
      objects.set(path, { data, type: options.type });
      return data.length;
    },
    async delete(path) {
      objects.delete(path);
    },
  };
  return { client, objects };
}

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pinedan-storage-"));
});

describe("storage.ts", () => {
  describe("LocalStorage", () => {
    it("writes into the site folder and returns the relative path", async () => {
      const storage: Storage = new LocalStorage(root);
      expect(await storage.put("images/a/x.jpg", new Uint8Array([1, 2, 3]), "image/jpeg")).toEqual({ url: "images/a/x.jpg" });
      expect(await Bun.file(join(root, "images/a/x.jpg")).bytes()).toEqual(new Uint8Array([1, 2, 3]));
    });

    it("refuses paths outside the site", async () => {
      expect((new LocalStorage(root) as Storage).put("../escape.jpg", new Uint8Array(), "image/jpeg")).rejects.toThrow(SourceError);
    });

    it("deletes files and ignores missing ones", async () => {
      const storage: Storage = new LocalStorage(root);
      await storage.put("images/x.jpg", new Uint8Array([1]), "image/jpeg");
      await storage.delete("images/x.jpg");
      expect(await Bun.file(join(root, "images/x.jpg")).exists()).toBe(false);
      await storage.delete("images/x.jpg");
    });

    it("reports other delete failures", async () => {
      await mkdir(join(root, "locked"));
      await Bun.write(join(root, "locked/x.jpg"), "x");
      await chmod(join(root, "locked"), 0o500);
      try {
        expect(new LocalStorage(root).delete("locked/x.jpg")).rejects.toThrow();
      } finally {
        await chmod(join(root, "locked"), 0o700);
      }
    });
  });

  describe("S3Storage", () => {
    it("writes objects with their type and returns the public URL", async () => {
      const { client, objects } = fakeClient();
      const storage = new S3Storage(config, client);
      expect(await storage.put("/media/home/clip one.mp4", new Uint8Array([9]), "video/mp4")).toEqual({
        url: "https://media.example.com/media/home/clip%20one.mp4",
      });
      expect(objects.get("media/home/clip one.mp4")).toEqual({ data: new Uint8Array([9]), type: "video/mp4" });
    });

    it("deletes objects", async () => {
      const { client, objects } = fakeClient();
      const storage = new S3Storage(config, client);
      await storage.put("a.mp4", new Uint8Array(), "video/mp4");
      await storage.delete("a.mp4");
      expect(objects.size).toBe(0);
    });

    it("refuses keys that climb out", async () => {
      const storage = new S3Storage(config, fakeClient().client);
      expect(storage.put("a/../b.mp4", new Uint8Array(), "video/mp4")).rejects.toThrow(StorageError);
      expect(() => storage.delete("/")).toThrow(StorageError);
    });

    it("builds a Bun S3 client when none is given", () => {
      expect(new S3Storage(config)).toBeInstanceOf(S3Storage);
    });
  });

  describe("s3ConfigFromEnv", () => {
    it("reads the PINEDAN_S3 variables", () => {
      expect(s3ConfigFromEnv(env)).toEqual(config);
    });

    it("needs every variable", () => {
      expect(s3ConfigFromEnv({ ...env, PINEDAN_S3_PUBLIC_URL: "" })).toBeNull();
    });

    it("defaults to the process environment", () => {
      expect(s3ConfigFromEnv()).toBe(Bun.env.PINEDAN_S3_BUCKET ? s3ConfigFromEnv(Bun.env) : null);
    });
  });

  describe("storageFor", () => {
    it("keeps images in the site", () => {
      expect(storageFor("image", { root, env })).toBeInstanceOf(LocalStorage);
    });

    it("sends video and files to the bucket", () => {
      const { client } = fakeClient();
      expect(storageFor("video", { root, env, client })).toBeInstanceOf(S3Storage);
      expect(storageFor("file", { root, env, client })).toBeInstanceOf(S3Storage);
    });

    it("explains the GitHub Pages limit when no bucket is set up", () => {
      expect(() => storageFor("video", { root, env: {} })).toThrow(StorageError);
      expect(bucketHelp).toContain("100 MB");
      expect(bucketHelp).toContain("PINEDAN_S3_BUCKET");
    });

    it("reads the process environment by default", () => {
      const run = () => storageFor("file", { root });
      if (s3ConfigFromEnv()) expect(run()).toBeInstanceOf(S3Storage);
      else expect(run).toThrow(StorageError);
    });
  });
});
