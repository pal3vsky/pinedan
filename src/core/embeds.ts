import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";

type Node = DefaultTreeAdapterMap["node"];

export type Provider = "youtube" | "vimeo" | "soundcloud" | "bandcamp" | "website";

export type Embed = {
  kind: "iframe" | "link";
  provider: Provider;
  url: string;
  src: string;
  title: string;
  ratio: string;
  allow?: string;
  description?: string;
  image?: string;
};

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type ResolveOptions = { fetch?: Fetch; timeout?: number; maxBytes?: number };

export class EmbedError extends Error {}

const videoAllow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
const youtubeId = /^[\w-]{11}$/;

export function normalizeUrl(input: string): URL {
  const trimmed = input.trim();
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new EmbedError(`not a URL: ${input}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new EmbedError(`not a web URL: ${input}`);
  return url;
}

function host(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
}

function segments(url: URL): string[] {
  return url.pathname.split("/").filter(Boolean);
}

export function parseSeconds(value: string | null): number {
  if (!value) return 0;
  if (/^\d+s?$/.test(value)) return parseInt(value, 10);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!match || !match[0]) return 0;
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  return parseInt(hours, 10) * 3600 + parseInt(minutes, 10) * 60 + parseInt(seconds, 10);
}

function youtube(url: URL): Embed | null {
  const name = host(url);
  const parts = segments(url);
  let id: string | undefined;
  let ratio = "16/9";
  if (name === "youtu.be") id = parts[0];
  else if (name === "youtube.com" || name === "youtube-nocookie.com") {
    if (parts[0] === "watch") id = url.searchParams.get("v") ?? undefined;
    else if (parts[0] === "embed" || parts[0] === "live" || parts[0] === "v") id = parts[1];
    else if (parts[0] === "shorts") {
      id = parts[1];
      ratio = "9/16";
    }
  } else return null;
  if (!id || !youtubeId.test(id)) return null;
  const hash = new URLSearchParams(url.hash.slice(1));
  const start = parseSeconds(url.searchParams.get("start") ?? url.searchParams.get("t") ?? hash.get("t"));
  return {
    kind: "iframe",
    provider: "youtube",
    url: url.href,
    src: `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ""}`,
    title: "YouTube video",
    ratio,
    allow: videoAllow,
  };
}

function vimeo(url: URL): Embed | null {
  const name = host(url);
  if (name !== "vimeo.com" && name !== "player.vimeo.com") return null;
  const parts = segments(url);
  const index = parts.findIndex((part) => /^\d+$/.test(part));
  if (index < 0) return null;
  const id = parts[index]!;
  const next = parts[index + 1];
  const hash = url.searchParams.get("h") ?? (next && /^[\da-f]+$/i.test(next) ? next : null);
  const time = /^#t=(\w+)$/.exec(url.hash)?.[1];
  return {
    kind: "iframe",
    provider: "vimeo",
    url: url.href,
    src: `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}${time ? `#t=${time}` : ""}`,
    title: "Vimeo video",
    ratio: "16/9",
    allow: "autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media",
  };
}

function soundcloud(url: URL): Embed | null {
  const name = host(url);
  if (name !== "soundcloud.com" && name !== "on.soundcloud.com") return null;
  const parts = segments(url);
  if (!parts.length) return null;
  const track = name === "soundcloud.com" && parts.length === 2 && parts[1] !== "sets";
  const canonical = `https://${name}/${parts.join("/")}`;
  return {
    kind: "iframe",
    provider: "soundcloud",
    url: url.href,
    src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(canonical)}&visual=true`,
    title: "SoundCloud player",
    ratio: track ? "3/2" : "1/1",
    allow: "autoplay",
  };
}

export function bandcampEmbed(url: URL, type: "album" | "track", id: string): Embed {
  return {
    kind: "iframe",
    provider: "bandcamp",
    url: url.href,
    src: `https://bandcamp.com/EmbeddedPlayer/${type}=${id}/size=large/bgcol=ffffff/linkcol=0687f5/tracklist=false/transparent=true/`,
    title: "Bandcamp player",
    ratio: "350/470",
  };
}

export function matchProvider(input: string): { provider: Provider; embed: Embed | null } {
  const url = normalizeUrl(input);
  for (const match of [youtube, vimeo, soundcloud]) {
    const embed = match(url);
    if (embed) return { provider: embed.provider, embed };
  }
  const bandcamp = host(url).endsWith("bandcamp.com") && /^\/(album|track)\//.test(url.pathname);
  return { provider: bandcamp ? "bandcamp" : "website", embed: null };
}

export type PageMeta = { title?: string; description?: string; image?: string; bandcamp?: { type: "album" | "track"; id: string } };

function textOf(node: Node): string {
  if (node.nodeName === "#text") return (node as DefaultTreeAdapterMap["textNode"]).value;
  return "childNodes" in node ? node.childNodes.map(textOf).join("") : "";
}

function bandcampFrom(properties: string | undefined, video: string | undefined): PageMeta["bandcamp"] {
  if (properties) {
    try {
      const parsed = JSON.parse(properties) as { item_type?: string; item_id?: number };
      if (parsed.item_id && (parsed.item_type === "a" || parsed.item_type === "t"))
        return { type: parsed.item_type === "a" ? "album" : "track", id: String(parsed.item_id) };
    } catch {}
  }
  const match = video && /\/(album|track)=(\d+)/.exec(video);
  return match ? { type: match[1] as "album" | "track", id: match[2]! } : undefined;
}

export function readMeta(html: string, base: URL): PageMeta {
  const meta: Record<string, string> = {};
  let title: string | undefined;
  const visit = (node: Node) => {
    if (node.nodeName === "title" && title === undefined) title = textOf(node);
    if (node.nodeName === "meta" && "attrs" in node) {
      const attrs = Object.fromEntries(node.attrs.map((attr) => [attr.name, attr.value]));
      const key = (attrs.property ?? attrs.name)?.toLowerCase();
      if (key && attrs.content !== undefined && !(key in meta)) meta[key] = attrs.content;
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  visit(parse(html));
  const clean = (value: string | undefined) => value?.replace(/\s+/g, " ").trim() || undefined;
  const image = clean(meta["og:image"] ?? meta["twitter:image"]);
  let absolute: string | undefined;
  try {
    absolute = image ? new URL(image, base).href : undefined;
  } catch {}
  return {
    title: clean(meta["og:title"]) ?? clean(title),
    description: clean(meta["og:description"] ?? meta.description),
    image: absolute,
    bandcamp: bandcampFrom(meta["bc-page-properties"], meta["og:video"] ?? meta["og:video:url"] ?? meta["og:video:secure_url"]),
  };
}

export async function readCapped(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, maxBytes));
}

async function fetchMeta(url: URL, options: Required<ResolveOptions>): Promise<PageMeta | null> {
  try {
    const response = await options.fetch(url.href, {
      signal: AbortSignal.timeout(options.timeout),
      redirect: "follow",
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": "pinedan (+https://github.com/pal3vsky/pinedan)" },
    });
    if (!response.ok || !/html/i.test(response.headers.get("content-type") ?? "text/html")) return null;
    return readMeta(await readCapped(response, options.maxBytes), new URL(response.url || url.href));
  } catch {
    return null;
  }
}

const oembedEndpoints: Partial<Record<Provider, string>> = {
  youtube: "https://www.youtube.com/oembed?format=json&url=",
  vimeo: "https://vimeo.com/api/oembed.json?url=",
  soundcloud: "https://soundcloud.com/oembed?format=json&url=",
};

async function fetchTitle(embed: Embed, options: Required<ResolveOptions>): Promise<string | null> {
  try {
    const response = await options.fetch(oembedEndpoints[embed.provider] + encodeURIComponent(embed.url), {
      signal: AbortSignal.timeout(options.timeout),
    });
    if (!response.ok) return null;
    const body = JSON.parse(await readCapped(response, options.maxBytes)) as { title?: unknown };
    return typeof body.title === "string" && body.title.trim() ? body.title.trim() : null;
  } catch {
    return null;
  }
}

function linkCard(url: URL, meta: PageMeta | null): Embed {
  return {
    kind: "link",
    provider: "website",
    url: url.href,
    src: url.href,
    title: meta?.title ?? host(url),
    ratio: "",
    description: meta?.description,
    image: meta?.image,
  };
}

export async function resolveEmbed(input: string, options: ResolveOptions = {}): Promise<Embed> {
  const settings: Required<ResolveOptions> = {
    fetch: options.fetch ?? ((url, init) => fetch(url, init)),
    timeout: options.timeout ?? 5000,
    maxBytes: options.maxBytes ?? 1024 * 1024,
  };
  const url = normalizeUrl(input);
  const { embed } = matchProvider(url.href);
  if (embed) {
    const title = await fetchTitle(embed, settings);
    return title ? { ...embed, title } : embed;
  }
  const meta = await fetchMeta(url, settings);
  if (meta?.bandcamp) return { ...bandcampEmbed(url, meta.bandcamp.type, meta.bandcamp.id), title: meta.title ?? "Bandcamp player" };
  return linkCard(url, meta);
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function embedHtml(embed: Embed): string {
  if (embed.kind === "link")
    return `<a data-block="embed" data-kind="link" href="${escapeHtml(embed.url)}">${escapeHtml(embed.title)}</a>`;
  const allow = embed.allow ? ` allow="${escapeHtml(embed.allow)}"` : "";
  return (
    `<div data-block="embed" data-src="${escapeHtml(embed.url)}" style="--ratio: ${escapeHtml(embed.ratio)}">` +
    `<iframe src="${escapeHtml(embed.src)}" title="${escapeHtml(embed.title)}" loading="lazy"${allow} allowfullscreen></iframe>` +
    `</div>`
  );
}
