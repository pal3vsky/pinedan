import { describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { routes as adoptRoutes } from "../../src/routes/adopt.ts";
import { routes } from "../../src/routes/index.ts";
import { routes as layoutRoutes } from "../../src/routes/layout.ts";
import { routes as mediaRoutes } from "../../src/routes/media.ts";
import { routes as publishRoutes } from "../../src/routes/publish.ts";
import { routes as richtextRoutes } from "../../src/routes/richtext.ts";
import { routes as structureRoutes } from "../../src/routes/structure.ts";
import { routes as tabsRoutes } from "../../src/routes/tabs.ts";
import { routes as themeRoutes } from "../../src/routes/theme.ts";

describe("index.ts", () => {
  describe("routes", () => {
    it("serves every feature's endpoints from one table", async () => {
      const site = new Site(await mkdtemp(join(tmpdir(), "pinedan-")));
      const all = Object.keys(routes(site));
      for (const each of [adoptRoutes, layoutRoutes, mediaRoutes, publishRoutes, richtextRoutes, structureRoutes, tabsRoutes, themeRoutes])
        for (const path of Object.keys(each(site))) expect(all).toContain(path);
      expect(all).toContain("/__pinedan/api/inner");
    });

    it("passes media options through to the media routes", async () => {
      const site = new Site(await mkdtemp(join(tmpdir(), "pinedan-")));
      const calls: string[] = [];
      const fetch = async (url: string | URL | Request) => (calls.push(String(url)), new Response("", { status: 404 }));
      const embed = routes(site, { media: { fetch: fetch as typeof globalThis.fetch } })["/__pinedan/api/embed"]!.POST!;
      await embed(new Request("http://x/__pinedan/api/embed", { method: "POST", body: JSON.stringify({ url: "https://example.com/thing" }) }));
      expect(calls.length).toBeGreaterThan(0);
    });
  });
});
