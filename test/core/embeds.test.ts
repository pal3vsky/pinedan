import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import {
  EmbedError,
  bandcampEmbed,
  embedHtml,
  escapeHtml,
  matchProvider,
  normalizeUrl,
  parseSeconds,
  readCapped,
  readMeta,
  resolveEmbed,
  type Fetch,
} from "../../src/core/embeds.ts";

const fixtures = join(import.meta.dir, "fixtures/embeds");
const fixture = (name: string) => Bun.file(join(fixtures, name)).text();

function html(body: string, headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" }): Response {
  return new Response(body, { headers });
}

function fakeFetch(routes: Record<string, () => Response | Promise<Response>>): Fetch & { calls: string[] } {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    const route = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
    if (!route) throw new Error(`offline: ${url}`);
    return route[1]();
  };
  return Object.assign(fn, { calls });
}

describe("embeds.ts", () => {
  describe("normalizeUrl", () => {
    it("adds https to bare hostnames", () => {
      expect(normalizeUrl("  example.com/a ").href).toBe("https://example.com/a");
    });

    it("rejects text that is not a URL", () => {
      expect(() => normalizeUrl("http://")).toThrow(EmbedError);
    });

    it("rejects non-web schemes", () => {
      expect(() => normalizeUrl("javascript:alert(1)")).toThrow(EmbedError);
    });
  });

  describe("parseSeconds", () => {
    it.each([
      [null, 0],
      ["", 0],
      ["90", 90],
      ["90s", 90],
      ["1m30s", 90],
      ["1h2m3s", 3723],
      ["2m", 120],
      ["soon", 0],
    ])("reads %p as %p seconds", (value, seconds) => {
      expect(parseSeconds(value)).toBe(seconds);
    });
  });

  describe("matchProvider", () => {
    const nocookie = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
    it.each([
      ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", nocookie, "16/9"],
      ["youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s", `${nocookie}?start=90`, "16/9"],
      ["https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share", nocookie, "16/9"],
      ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", nocookie, "16/9"],
      ["https://youtu.be/dQw4w9WgXcQ?si=abc&t=42", `${nocookie}?start=42`, "16/9"],
      ["https://youtu.be/dQw4w9WgXcQ#t=10s", `${nocookie}?start=10`, "16/9"],
      ["https://www.youtube.com/shorts/dQw4w9WgXcQ", nocookie, "9/16"],
      ["https://www.youtube.com/embed/dQw4w9WgXcQ?start=30", `${nocookie}?start=30`, "16/9"],
      ["https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", nocookie, "16/9"],
      ["https://www.youtube.com/live/dQw4w9WgXcQ?si=x", nocookie, "16/9"],
      ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871", "16/9"],
      ["https://vimeo.com/76979871/8272103f6e", "https://player.vimeo.com/video/76979871?h=8272103f6e", "16/9"],
      ["https://vimeo.com/76979871#t=30s", "https://player.vimeo.com/video/76979871#t=30s", "16/9"],
      ["https://vimeo.com/channels/staffpicks/76979871", "https://player.vimeo.com/video/76979871", "16/9"],
      ["https://player.vimeo.com/video/76979871?h=abc123", "https://player.vimeo.com/video/76979871?h=abc123", "16/9"],
      [
        "https://soundcloud.com/dan-freder/accretion?utm_source=x",
        "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fdan-freder%2Faccretion&visual=true",
        "3/2",
      ],
      [
        "https://soundcloud.com/dan-freder/sets/drawn-on",
        "https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fdan-freder%2Fsets%2Fdrawn-on&visual=true",
        "1/1",
      ],
      [
        "https://on.soundcloud.com/AbC12",
        "https://w.soundcloud.com/player/?url=https%3A%2F%2Fon.soundcloud.com%2FAbC12&visual=true",
        "1/1",
      ],
    ])("embeds %s", (url, src, ratio) => {
      const { provider, embed } = matchProvider(url);
      expect(embed).not.toBeNull();
      expect(embed!.provider).toBe(provider);
      expect(embed!.kind).toBe("iframe");
      expect(embed!.src).toBe(src);
      expect(embed!.ratio).toBe(ratio);
    });

    it("keeps the pasted URL as the original", () => {
      expect(matchProvider("https://youtu.be/dQw4w9WgXcQ").embed!.url).toBe("https://youtu.be/dQw4w9WgXcQ");
    });

    it.each([
      ["https://dan.bandcamp.com/album/accretion", "bandcamp"],
      ["https://dan.bandcamp.com/track/pyramid", "bandcamp"],
      ["https://dan.bandcamp.com/music", "website"],
      ["https://danielfreder.com/", "website"],
      ["https://www.youtube.com/watch?v=short", "website"],
      ["https://www.youtube.com/@channel", "website"],
      ["https://youtu.be/", "website"],
      ["https://vimeo.com/about", "website"],
      ["https://soundcloud.com/", "website"],
    ])("needs a fetch for %s (%s)", (url, provider) => {
      expect(matchProvider(url)).toEqual({ provider: provider as "bandcamp" | "website", embed: null });
    });
  });

  describe("readMeta", () => {
    it("prefers open graph tags and decodes entities", async () => {
      const meta = readMeta(await fixture("article.html"), new URL("https://example.com/posts/1"));
      expect(meta).toEqual({
        title: `The Real "Title" & More`,
        description: "An <og> description",
        image: "https://example.com/media/cover.jpg",
        bandcamp: undefined,
      });
    });

    it("falls back to the title element and description meta", async () => {
      expect(readMeta(await fixture("bare.html"), new URL("https://example.com/"))).toEqual({
        title: "Just a title",
        description: "Only the description tag",
        image: undefined,
        bandcamp: undefined,
      });
    });

    it("reads the Bandcamp album id from bc-page-properties", async () => {
      const meta = readMeta(await fixture("bandcamp-album.html"), new URL("https://dan.bandcamp.com/album/accretion"));
      expect(meta.bandcamp).toEqual({ type: "album", id: "2489127389" });
    });

    it("falls back to og:video for the Bandcamp track id", async () => {
      const meta = readMeta(await fixture("bandcamp-track.html"), new URL("https://dan.bandcamp.com/track/pyramid"));
      expect(meta.bandcamp).toEqual({ type: "track", id: "31337" });
    });

    it("ignores page properties without an item", () => {
      const page = `<meta name="bc-page-properties" content='{"item_type":"b","item_id":5}'>`;
      expect(readMeta(page, new URL("https://x.bandcamp.com/")).bandcamp).toBeUndefined();
    });

    it("drops image URLs it cannot resolve", () => {
      expect(readMeta(`<meta property="og:image" content="http://[bad">`, new URL("https://x.com/")).image).toBeUndefined();
    });
  });

  describe("readCapped", () => {
    it("stops reading at the byte cap", async () => {
      expect(await readCapped(new Response("a".repeat(5000)), 100)).toBe("a".repeat(100));
    });

    it("returns nothing for an empty body", async () => {
      expect(await readCapped(new Response(null), 100)).toBe("");
    });
  });

  describe("resolveEmbed", () => {
    it("uses the oEmbed title for video providers", async () => {
      const fetch = fakeFetch({ "https://www.youtube.com/oembed": () => Response.json({ title: " Dan live " }) });
      const embed = await resolveEmbed("https://youtu.be/dQw4w9WgXcQ", { fetch });
      expect(embed.title).toBe("Dan live");
      expect(fetch.calls[0]).toBe("https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fyoutu.be%2FdQw4w9WgXcQ");
    });

    it("keeps the provider title when oEmbed fails", async () => {
      const fetch = fakeFetch({ "https://vimeo.com/api": () => new Response("nope", { status: 404 }) });
      expect((await resolveEmbed("https://vimeo.com/1", { fetch })).title).toBe("Vimeo video");
    });

    it("keeps the provider title when oEmbed has no title", async () => {
      const fetch = fakeFetch({ "https://soundcloud.com/oembed": () => Response.json({ title: "" }) });
      expect((await resolveEmbed("https://soundcloud.com/a/b", { fetch })).title).toBe("SoundCloud player");
    });

    it("keeps the provider title when the network is down", async () => {
      expect((await resolveEmbed("https://vimeo.com/1", { fetch: fakeFetch({}) })).title).toBe("Vimeo video");
    });

    it("turns a Bandcamp album page into a player", async () => {
      const body = await fixture("bandcamp-album.html");
      const embed = await resolveEmbed("https://dan.bandcamp.com/album/accretion", { fetch: fakeFetch({ "https://dan.bandcamp.com": () => html(body) }) });
      expect(embed).toEqual({
        ...bandcampEmbed(new URL("https://dan.bandcamp.com/album/accretion"), "album", "2489127389"),
        title: "Accretion, by Dan Freder",
      });
      expect(embed.src).toBe(
        "https://bandcamp.com/EmbeddedPlayer/album=2489127389/size=large/bgcol=ffffff/linkcol=0687f5/tracklist=false/transparent=true/",
      );
    });

    it("finds Bandcamp players on custom domains", async () => {
      const body = await fixture("bandcamp-track.html");
      const embed = await resolveEmbed("https://music.danfreder.com/track/pyramid", { fetch: fakeFetch({ "https://music": () => html(body) }) });
      expect(embed.provider).toBe("bandcamp");
      expect(embed.src).toContain("/track=31337/");
      expect(embed.title).toBe("Pyramid Scheme | Dan Freder");
    });

    it("names the Bandcamp player when the page has no title", async () => {
      const body = `<meta property="og:video" content="https://bandcamp.com/EmbeddedPlayer/album=7/">`;
      const embed = await resolveEmbed("https://x.bandcamp.com/album/y", { fetch: fakeFetch({ "https://x": () => html(body) }) });
      expect(embed.title).toBe("Bandcamp player");
    });

    it("degrades Bandcamp to a link card when the page fails", async () => {
      const embed = await resolveEmbed("https://dan.bandcamp.com/album/accretion", { fetch: fakeFetch({}) });
      expect(embed).toEqual({
        kind: "link",
        provider: "website",
        url: "https://dan.bandcamp.com/album/accretion",
        src: "https://dan.bandcamp.com/album/accretion",
        title: "dan.bandcamp.com",
        ratio: "",
        description: undefined,
        image: undefined,
      });
    });

    it("builds a link card from page metadata", async () => {
      const body = await fixture("article.html");
      const embed = await resolveEmbed("https://www.example.com/posts/1", { fetch: fakeFetch({ "https://www.example.com": () => html(body) }) });
      expect(embed.kind).toBe("link");
      expect(embed.title).toBe(`The Real "Title" & More`);
      expect(embed.description).toBe("An <og> description");
      expect(embed.image).toBe("https://www.example.com/media/cover.jpg");
    });

    it("falls back to the hostname for non-HTML responses", async () => {
      const fetch = fakeFetch({ "https://www.example.com": () => html("%PDF", { "content-type": "application/pdf" }) });
      expect((await resolveEmbed("https://www.example.com/a.pdf", { fetch })).title).toBe("example.com");
    });

    it("falls back to the hostname for error pages", async () => {
      const fetch = fakeFetch({ "https://example.com": () => new Response("<title>404</title>", { status: 404 }) });
      expect((await resolveEmbed("example.com", { fetch })).title).toBe("example.com");
    });

    it("passes a timeout signal to fetch", async () => {
      let signal: AbortSignal | null | undefined;
      const fetch: Fetch = (_, init) => {
        signal = init.signal;
        return new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)));
      };
      const embed = await resolveEmbed("https://slow.example/", { fetch, timeout: 20 });
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(embed.title).toBe("slow.example");
    });

    it("uses the global fetch by default", async () => {
      const server = Bun.serve({ port: 0, fetch: () => html("<title>Local</title>") });
      try {
        expect((await resolveEmbed(`http://localhost:${server.port}/`)).title).toBe("Local");
      } finally {
        server.stop(true);
      }
    });

    it("rejects input that is not a URL", async () => {
      expect(resolveEmbed("ftp://x", { fetch: fakeFetch({}) })).rejects.toThrow(EmbedError);
    });
  });

  describe("escapeHtml", () => {
    it("escapes markup and quotes", () => {
      expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    });
  });

  describe("embedHtml", () => {
    it("writes the iframe block from docs/blocks.md", () => {
      const { embed } = matchProvider("https://youtu.be/dQw4w9WgXcQ");
      expect(embedHtml({ ...embed!, title: "…" })).toBe(
        `<div data-block="embed" data-src="https://youtu.be/dQw4w9WgXcQ" style="--ratio: 16/9">` +
          `<iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" title="…" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>` +
          `</div>`,
      );
    });

    it("writes the link block from docs/blocks.md", () => {
      expect(embedHtml({ kind: "link", provider: "website", url: "https://example.com", src: "https://example.com", title: "example.com", ratio: "" })).toBe(
        `<a data-block="embed" data-kind="link" href="https://example.com">example.com</a>`,
      );
    });

    it("omits allow when the provider has none", () => {
      expect(embedHtml(bandcampEmbed(new URL("https://x.bandcamp.com/album/y"), "album", "1"))).not.toContain("allow=");
    });

    it("escapes every value", () => {
      const out = embedHtml({
        kind: "iframe",
        provider: "website",
        url: `https://x.com/?a=1&b="2"`,
        src: `https://x.com/"><script>`,
        title: `<b>"hi"</b>`,
        ratio: `1"/>`,
        allow: `"x"`,
      });
      expect(out).not.toContain("<script>");
      expect(out).not.toContain("<b>");
      expect(out).toContain(`data-src="https://x.com/?a=1&amp;b=&quot;2&quot;"`);
      expect(out).toContain(`style="--ratio: 1&quot;/&gt;"`);
      const link = embedHtml({ kind: "link", provider: "website", url: `https://x.com/"`, src: "", title: "<i>", ratio: "" });
      expect(link).toBe(`<a data-block="embed" data-kind="link" href="https://x.com/&quot;">&lt;i&gt;</a>`);
    });
  });
});
