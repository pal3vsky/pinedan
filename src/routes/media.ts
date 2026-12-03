import { posix } from "node:path";
import { EmbedError, embedHtml, resolveEmbed, type Fetch } from "../core/embeds.ts";
import { MediaError, ingestImage, pageSlug, slugify, stem, svgSize } from "../core/media.ts";
import type { Site } from "../core/site.ts";
import { SourceError } from "../core/source.ts";
import { StorageError, storageFor, type S3Like, type StorageKind } from "../core/storage.ts";

type Handler = (req: Request) => Promise<Response>;

export type MediaRouteOptions = { fetch?: Fetch; env?: Record<string, string | undefined>; client?: S3Like };

export type MediaEntry = { path: string; bytes: number; width: number | null; height: number | null; pages: string[] };

const imageExtensions = /\.(jpe?g|png|gif|webp|avif|svg|heic|heif|tiff?|bmp)$/i;
const videoExtensions = /\.(mp4|m4v|mov|webm|ogv|mkv|avi)$/i;

export function kindOf(file: File): StorageKind {
  if (file.type.startsWith("image/") || imageExtensions.test(file.name)) return "image";
  if (file.type.startsWith("video/") || videoExtensions.test(file.name)) return "video";
  return "file";
}

function failure(error: unknown): Response {
  if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
  if (error instanceof MediaError || error instanceof StorageError || error instanceof EmbedError || error instanceof SyntaxError)
    return Response.json({ error: error.message }, { status: 400 });
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && code.startsWith("ERR_IMAGE_")) return Response.json({ error: (error as Error).message }, { status: 400 });
  throw error;
}

export function references(html: string, page: string): Set<string> {
  const found = new Set<string>();
  const values = [
    ...[...html.matchAll(/=\s*(?:"([^"]*)"|'([^']*)')/g)].flatMap((match) => (match[1] ?? match[2] ?? "").split(",")),
    ...[...html.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((match) => match[1]!),
  ];
  for (const value of values) {
    const raw = value.trim().split(/\s+/)[0]?.replace(/[?#].*$/, "");
    if (!raw || /^[a-z][a-z\d+.-]*:|^\/\//i.test(raw)) continue;
    let decoded = raw.replace(/&amp;/g, "&");
    try {
      decoded = decodeURI(decoded);
    } catch {}
    const path = decoded.startsWith("/") ? posix.normalize(decoded.slice(1)) : posix.join(posix.dirname(page), decoded);
    if (!path.startsWith("..")) found.add(path);
  }
  return found;
}

async function size(site: Site, path: string): Promise<{ width: number | null; height: number | null }> {
  const file = Bun.file(site.resolve(path));
  if (path.toLowerCase().endsWith(".svg")) return svgSize(await file.bytes());
  try {
    const { width, height } = await new Bun.Image(file).metadata();
    return { width, height };
  } catch {
    return { width: null, height: null };
  }
}

export async function listMedia(site: Site): Promise<MediaEntry[]> {
  const [images, pages] = await Promise.all([site.images(), site.pages()]);
  const used = await Promise.all(pages.map(async (page) => [page, references(await site.read(page), page)] as const));
  return Promise.all(
    images.map(async (path) => ({
      path,
      bytes: Bun.file(site.resolve(path)).size,
      ...(await size(site, path)),
      pages: used.filter(([, paths]) => paths.has(path)).map(([page]) => page),
    })),
  );
}

async function upload(site: Site, req: Request, options: MediaRouteOptions): Promise<Response> {
  const form = await req.formData();
  const file = form.get("file");
  const page = form.get("page");
  if (!(file instanceof File)) throw new MediaError("no file in upload");
  if (typeof page !== "string" || !page) throw new MediaError("upload needs the page it belongs to");
  const kind = kindOf(file);
  const storage = storageFor(kind, { root: site.root, env: options.env, client: options.client });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === "image") {
    const image = await ingestImage(bytes, { name: file.name, page, taken: (path) => Bun.file(site.resolve(path)).exists() });
    const { url } = await storage.put(image.path, image.bytes, image.type);
    return Response.json({ path: url, width: image.width, height: image.height, bytes: image.bytes.length });
  }
  const extension = /\.([a-z\d]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "bin";
  const key = `media/${pageSlug(page)}/${slugify(stem(file.name), "file")}-${Bun.randomUUIDv7("hex").slice(-8)}.${extension}`;
  const { url } = await storage.put(key, bytes, file.type || "application/octet-stream");
  return Response.json({ path: url, width: null, height: null, bytes: bytes.length });
}

export function routes(site: Site, options: MediaRouteOptions = {}): Record<string, Partial<Record<"GET" | "POST", Handler>>> {
  return {
    "/__pinedan/api/upload": {
      POST: (req) => upload(site, req, options).catch(failure),
    },
    "/__pinedan/api/embed": {
      POST: async (req) => {
        try {
          const { url } = (await req.json()) as { url?: unknown };
          if (typeof url !== "string") throw new EmbedError("embed needs a url");
          const embed = await resolveEmbed(url, { fetch: options.fetch });
          return Response.json({ embed, html: embedHtml(embed) });
        } catch (error) {
          return failure(error);
        }
      },
    },
    "/__pinedan/api/media": {
      GET: async () => Response.json(await listMedia(site)),
    },
  };
}
