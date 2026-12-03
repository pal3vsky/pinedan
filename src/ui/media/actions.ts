import { signal } from "@preact/signals";
import { embed as embedBlock, image as imageBlock, linkEmbed } from "../../kit/templates.ts";
import { api, fileOf, send, type EditBody } from "../api.ts";
import { host, frameDocument } from "../host.ts";
import { selected } from "../selection.ts";
import { altFromName, fallbackPlace, placeFor, srcFor, type Place } from "./drop.ts";

export type Uploaded = { path: string; width: number | null; height: number | null; bytes: number };

export type Embed = { kind: "iframe" | "link"; provider: string; url: string; src: string; title: string; ratio: string };

export type MediaEntry = { path: string; bytes: number; width: number | null; height: number | null; pages: string[] };

export type Upload = { name: string; progress: number };

export const uploads = signal<Upload[]>([]);

function frameState() {
  const document = frameDocument();
  if (!document) throw new Error("The page is still loading. Try again in a moment.");
  return { document, file: fileOf(document.location), hash: document.documentElement.dataset.pdHash! };
}

export function currentPlace(): { place: Place | null; fallback: boolean } {
  const document = frameDocument();
  const element = selected.peek();
  const place = element?.isConnected ? placeFor(element) : null;
  if (place) return { place, fallback: false };
  return { place: document ? fallbackPlace(document) : null, fallback: true };
}

function track(name: string, progress: number | null) {
  const rest = uploads.peek().filter((upload) => upload.name !== name);
  uploads.value = progress === null ? rest : [...rest, { name, progress }];
}

export function uploadFile(file: File, page: string): Promise<Uploaded> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    form.append("page", page);
    const request = new XMLHttpRequest();
    request.open("POST", "/__pinedan/api/upload");
    request.responseType = "json";
    request.upload.onprogress = (event) => event.lengthComputable && track(file.name, event.loaded / event.total);
    request.onload = () => {
      track(file.name, null);
      if (request.status >= 200 && request.status < 300) resolve(request.response as Uploaded);
      else reject(new Error(plainUploadError((request.response as { error?: string } | null)?.error ?? request.statusText, file.name)));
    };
    request.onerror = () => {
      track(file.name, null);
      reject(new Error(`Couldn't upload ${file.name}. Is pinedan still running?`));
    };
    track(file.name, 0);
    request.send(form);
  });
}

export function plainUploadError(message: string, name: string): string {
  if (/decode|unsupported|ERR_IMAGE|not an image/i.test(message)) return `${name} doesn't look like an image pinedan can read.`;
  return `Couldn't upload ${name}: ${message}`;
}

export function embedHtml(embed: Embed): string {
  return embed.kind === "link"
    ? linkEmbed({ url: embed.url, label: embed.title })
    : embedBlock({ url: embed.url, src: embed.src, title: embed.title, ratio: embed.ratio || undefined });
}

async function insertBlock(place: Place, html: string) {
  const { file, hash } = frameState();
  await send("structure", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ file, hash, op: { kind: "insert", target: Number(place.target.dataset.pd), position: place.position, html } }),
  });
  host.reloadPage();
  host.changed();
}

async function attempt<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    host.say((error as Error).message, true);
    return null;
  }
}

function placeOrFail(place: Place | null): Place {
  if (!place) throw new Error("Couldn't find a spot for it on this page. Click a section first.");
  return place;
}

export function insertImages(files: File[], place: Place | null, fallback = false) {
  return attempt(async () => {
    const images = files.filter((file) => file.type.startsWith("image/") || /\.(jpe?g|png|gif|webp|avif|svg|heic|heif)$/i.test(file.name));
    if (!images.length) throw new Error("Only images can be added here. For a video, paste its link instead.");
    const target = placeOrFail(place);
    const { file } = frameState();
    const uploaded = await Promise.all(images.map((image) => uploadFile(image, file)));
    const html = uploaded.map((each, index) => imageBlock({ src: srcFor(file, each.path), alt: altFromName(images[index]!.name) })).join("\n");
    await insertBlock(target, html);
    host.say(fallback ? "Added at the end of the page" : uploaded.length === 1 ? "Image added" : `${uploaded.length} images added`);
    return uploaded;
  });
}

export function insertExistingImage(path: string, place: Place | null, fallback = false) {
  return attempt(async () => {
    const target = placeOrFail(place);
    const { file } = frameState();
    await insertBlock(target, imageBlock({ src: srcFor(file, path), alt: altFromName(path) }));
    host.say(fallback ? "Added at the end of the page" : "Image added");
  });
}

export async function resolveLink(url: string): Promise<Embed> {
  const { embed } = await send<{ embed: Embed }>("embed", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: url.trim() }),
  });
  return embed;
}

export function insertLink(url: string, place: Place | null, fallback = false) {
  return attempt(async () => {
    const target = placeOrFail(place);
    const embed = await resolveLink(url);
    await insertBlock(target, embedHtml(embed));
    host.say(fallback ? "Added at the end of the page" : embed.kind === "link" ? "Link added" : "Video added");
  });
}

async function saveAttributes(changes: EditBody[], message: string) {
  const { document, file, hash } = frameState();
  const result = await api.edits(file, hash, changes);
  document.documentElement.dataset.pdHash = result.hash;
  host.changed();
  host.say(message);
}

function idOf(element: Element): number {
  return Number((element as HTMLElement).dataset.pd);
}

export function imageChanges(image: HTMLImageElement, src: string): EditBody[] {
  const old = image.getAttribute("src");
  const changes: EditBody[] = [{ kind: "attribute", id: idOf(image), name: "src", value: src }];
  if (image.hasAttribute("srcset")) changes.push({ kind: "attribute", id: idOf(image), name: "srcset", value: null });
  const link = image.parentElement;
  if (link?.tagName === "A" && link.hasAttribute("data-pd") && link.getAttribute("href") === old)
    changes.push({ kind: "attribute", id: idOf(link), name: "href", value: src });
  return changes;
}

export function replaceImage(image: HTMLImageElement, path: string) {
  return attempt(async () => {
    const { file } = frameState();
    const src = srcFor(file, path);
    const changes = imageChanges(image, src);
    await saveAttributes(changes, "Image replaced");
    image.removeAttribute("srcset");
    image.setAttribute("src", src);
    if (changes.some((change) => change.kind === "attribute" && change.name === "href")) image.parentElement!.setAttribute("href", src);
  });
}

export function replaceWithUpload(image: HTMLImageElement, upload: File) {
  return attempt(async () => {
    const uploaded = await uploadFile(upload, frameState().file);
    await replaceImage(image, uploaded.path);
  });
}

export function setAlt(image: HTMLImageElement, alt: string) {
  if ((image.getAttribute("alt") ?? "") === alt) return Promise.resolve(null);
  return attempt(async () => {
    await saveAttributes([{ kind: "attribute", id: idOf(image), name: "alt", value: alt }], "Description saved");
    image.setAttribute("alt", alt);
  });
}

export function setImageLink(image: HTMLImageElement, href: string) {
  return attempt(async () => {
    const link = image.parentElement?.tagName === "A" ? image.parentElement : null;
    const value = href.trim();
    if (link && value) {
      if (link.getAttribute("href") === value) return;
      await saveAttributes([{ kind: "attribute", id: idOf(link), name: "href", value }], "Link saved");
      link.setAttribute("href", value);
      return;
    }
    if (!link && !value) return;
    const { file, hash } = frameState();
    const op = link ? { kind: "unwrap", id: idOf(link) } : { kind: "wrap", ids: [idOf(image)], open: `<a href="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">`, close: "</a>" };
    await send("structure", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file, hash, op }) });
    host.reloadPage();
    host.changed();
    host.say(link ? "Link removed" : "Link saved");
  });
}

export function embedUrlOf(element: HTMLElement): string {
  return element.getAttribute("data-src") ?? element.getAttribute("href") ?? element.querySelector("iframe")?.getAttribute("src") ?? element.getAttribute("src") ?? "";
}

export function changeEmbed(element: HTMLElement, url: string) {
  return attempt(async () => {
    if (!url.trim() || url.trim() === embedUrlOf(element)) return;
    const embed = await resolveLink(url);
    const iframe = element.tagName === "IFRAME" ? element : element.querySelector("iframe");
    const isBlock = element.getAttribute("data-block") === "embed";
    if (iframe && embed.kind === "iframe") {
      const changes: EditBody[] = [
        { kind: "attribute", id: idOf(iframe), name: "src", value: embed.src },
        { kind: "attribute", id: idOf(iframe), name: "title", value: embed.title },
      ];
      if (isBlock) {
        const style = element.getAttribute("style") ?? "";
        const ratio = /--ratio\s*:[^;]*/.test(style) ? style.replace(/--ratio\s*:[^;]*/, `--ratio: ${embed.ratio}`) : `--ratio: ${embed.ratio}${style ? `; ${style}` : ""}`;
        changes.push({ kind: "attribute", id: idOf(element), name: "data-src", value: embed.url }, { kind: "attribute", id: idOf(element), name: "style", value: ratio });
      }
      await saveAttributes(changes, "Video changed");
      host.reloadPage();
      return;
    }
    if (!iframe && embed.kind === "link" && element.tagName === "A") {
      await saveAttributes([{ kind: "attribute", id: idOf(element), name: "href", value: embed.url }], "Link changed");
      element.setAttribute("href", embed.url);
      return;
    }
    const { file, hash } = frameState();
    const id = idOf(element);
    const json = { "content-type": "application/json" };
    const inserted = await send<{ hash: string }>("structure", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ file, hash, op: { kind: "insert", target: id, position: "after", html: embedHtml(embed) } }),
    });
    await send("structure", { method: "POST", headers: json, body: JSON.stringify({ file, hash: inserted.hash, op: { kind: "remove", id } }) });
    host.reloadPage();
    host.changed();
    host.say("Embed changed");
  });
}

export function listMedia() {
  return send<MediaEntry[]>("media");
}
