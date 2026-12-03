import { mkdir, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { Site } from "./site.ts";

export interface Storage {
  put(path: string, bytes: Uint8Array, type: string): Promise<{ url: string }>;
  delete(path: string): Promise<void>;
}

export type S3Config = {
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string;
};

export type S3Like = {
  write(path: string, data: Uint8Array, options: { type: string }): Promise<number>;
  delete(path: string): Promise<void>;
};

export type StorageKind = "image" | "video" | "file";

export class StorageError extends Error {}

export class LocalStorage implements Storage {
  private site: Site;

  constructor(root: string) {
    this.site = new Site(root);
  }

  async put(path: string, bytes: Uint8Array): Promise<{ url: string }> {
    const target = this.site.resolve(path);
    await mkdir(dirname(target), { recursive: true });
    await Bun.write(target, bytes);
    return { url: path };
  }

  async delete(path: string): Promise<void> {
    await unlink(this.site.resolve(path)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

function checkKey(path: string): string {
  const key = path.replace(/^\/+/, "");
  if (!key || key.split("/").some((part) => part === ".." || part === ".")) throw new StorageError(`bad storage path: ${path}`);
  return key;
}

export class S3Storage implements Storage {
  private client: S3Like;
  private publicBaseUrl: string;

  constructor(config: S3Config, client?: S3Like) {
    const { publicBaseUrl, ...options } = config;
    this.client = client ?? new Bun.S3Client(options);
    this.publicBaseUrl = publicBaseUrl.replace(/\/+$/, "");
  }

  async put(path: string, bytes: Uint8Array, type: string): Promise<{ url: string }> {
    const key = checkKey(path);
    await this.client.write(key, bytes, { type });
    return { url: `${this.publicBaseUrl}/${key.split("/").map(encodeURIComponent).join("/")}` };
  }

  delete(path: string): Promise<void> {
    return this.client.delete(checkKey(path));
  }
}

export function s3ConfigFromEnv(env: Record<string, string | undefined> = Bun.env): S3Config | null {
  const config = {
    bucket: env.PINEDAN_S3_BUCKET,
    endpoint: env.PINEDAN_S3_ENDPOINT,
    accessKeyId: env.PINEDAN_S3_ACCESS_KEY_ID,
    secretAccessKey: env.PINEDAN_S3_SECRET_ACCESS_KEY,
    publicBaseUrl: env.PINEDAN_S3_PUBLIC_URL,
  };
  return Object.values(config).every(Boolean) ? (config as S3Config) : null;
}

export const bucketHelp =
  "Videos and large files can't go in the site repo: GitHub Pages rejects files over 100 MB and the repo gets slow long before that. " +
  "Set up an S3-compatible bucket (for example Cloudflare R2) and set PINEDAN_S3_BUCKET, PINEDAN_S3_ENDPOINT, PINEDAN_S3_ACCESS_KEY_ID, " +
  "PINEDAN_S3_SECRET_ACCESS_KEY and PINEDAN_S3_PUBLIC_URL, or embed the video from YouTube or Vimeo instead.";

export type StorageOptions = { root: string; env?: Record<string, string | undefined>; client?: S3Like };

export function storageFor(kind: StorageKind, { root, env = Bun.env, client }: StorageOptions): Storage {
  if (kind === "image") return new LocalStorage(root);
  const config = s3ConfigFromEnv(env);
  if (!config) throw new StorageError(bucketHelp);
  return new S3Storage(config, client);
}
