export type IngestOptions = { name: string; page: string; taken?: (path: string) => Promise<boolean> };

export type IngestedImage = { path: string; width: number; height: number; bytes: Uint8Array; type: string };

export class MediaError extends Error {}

export const maxEdge = 2000;
export const jpegQuality = 82;

export function slugify(value: string, fallback = "image"): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return slug || fallback;
}

export function pageSlug(page: string): string {
  const path = page
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\.html?$/i, "")
    .replace(/(^|\/)index$/i, "");
  return slugify(path.replace(/\//g, "-"), "home");
}

export function stem(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  return base.replace(/\.[^.]*$/, "");
}

export async function uniquePath(folder: string, base: string, extension: string, taken: (path: string) => Promise<boolean>): Promise<string> {
  for (let index = 1; ; index++) {
    const path = `${folder}/${base}${index > 1 ? `-${index}` : ""}.${extension}`;
    if (!(await taken(path))) return path;
  }
}

export function isSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, 1024)).replace(/^﻿/, "");
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(head);
}

export function svgSize(bytes: Uint8Array): { width: number; height: number } {
  const tag = /<svg[^>]*>/i.exec(new TextDecoder().decode(bytes))?.[0] ?? "";
  const attribute = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i").exec(tag)?.[1];
  const box = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(tag);
  const width = Number(attribute("width") ?? box?.[1] ?? 0);
  const height = Number(attribute("height") ?? box?.[2] ?? 0);
  return { width: Math.round(width), height: Math.round(height) };
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

export function hasAlpha(bytes: Uint8Array): boolean {
  if (ascii(bytes, 1, 3) === "PNG") {
    const colorType = bytes[25];
    if (colorType === 4 || colorType === 6) return true;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let offset = 8; offset + 8 <= bytes.length; ) {
      const type = ascii(bytes, offset + 4, 4);
      if (type === "tRNS") return true;
      if (type === "IDAT") return false;
      offset += 12 + view.getUint32(offset);
    }
    return false;
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    const chunk = ascii(bytes, 12, 4);
    if (chunk === "VP8X") return ((bytes[20] ?? 0) & 0x10) !== 0;
    if (chunk === "VP8L") return ((bytes[24] ?? 0) & 0x10) !== 0;
  }
  return false;
}

export async function ingestImage(input: Uint8Array, { name, page, taken = async () => false }: IngestOptions): Promise<IngestedImage> {
  const folder = `images/${pageSlug(page)}`;
  const base = slugify(stem(name));
  if (isSvg(input)) {
    const path = await uniquePath(folder, base, "svg", taken);
    return { path, ...svgSize(input), bytes: input, type: "image/svg+xml" };
  }
  const bytes = input.slice();
  let metadata: Bun.Image.Metadata;
  try {
    metadata = await new Bun.Image(bytes).metadata();
  } catch (error) {
    throw new MediaError(`${name} is not an image pinedan can read (${(error as { code?: string }).code ?? "unknown"})`);
  }
  if (metadata.format === "gif") {
    const path = await uniquePath(folder, base, "gif", taken);
    return { path, width: metadata.width, height: metadata.height, bytes, type: "image/gif" };
  }
  const png = hasAlpha(bytes);
  const image = new Bun.Image(bytes).resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true });
  const output = await (png ? image.png({ compressionLevel: 9 }) : image.jpeg({ quality: jpegQuality })).bytes();
  const path = await uniquePath(folder, base, png ? "png" : "jpg", taken);
  return { path, width: image.width, height: image.height, bytes: output, type: png ? "image/png" : "image/jpeg" };
}
