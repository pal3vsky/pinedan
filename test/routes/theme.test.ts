import { beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { SourceError } from "../../src/core/source.ts";
import { blankSite, themeCss } from "../../src/kit/templates.ts";
import { applyThemeOp, routes, type ThemeOp } from "../../src/routes/theme.ts";

let site: Site;

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), "pinedan-theme-route-"));
  for (const [file, content] of Object.entries(await blankSite("Test"))) await Bun.write(join(root, file), content);
  site = new Site(root);
});

function get(page?: string): Promise<Response> {
  const query = page === undefined ? "" : `?page=${encodeURIComponent(page)}`;
  return routes(site)["/__pinedan/api/theme"]!.GET!(new Request(`http://localhost/__pinedan/api/theme${query}`));
}

function post(body: unknown): Promise<Response> {
  return routes(site)["/__pinedan/api/theme"]!.POST!(new Request("http://localhost/__pinedan/api/theme", { method: "POST", body: JSON.stringify(body) }));
}

describe("theme.ts", () => {
  describe("applyThemeOp", () => {
    it("sets tokens, loads and switches fonts, and drops unused imports", () => {
      const accent = applyThemeOp(themeCss(), { op: "set", tokens: { "--color-accent": "#ff0000" } });
      expect(accent).toContain("--color-accent: #ff0000;");
      const inter = applyThemeOp(accent, { op: "font", token: "--font-body", family: "Inter", google: true, weights: [400] });
      expect(inter).toStartWith(`@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap");`);
      expect(inter).toContain(`--font-body: "Inter", sans-serif;`);
      const georgia = applyThemeOp(inter, { op: "font", token: "--font-body", family: "Georgia", fallback: "serif" });
      expect(georgia).toBe(accent.replace(/--font-body: .*;/, `--font-body: "Georgia", serif;`));
      expect(applyThemeOp(inter, { op: "font", token: "--font-body", family: null })).not.toContain("--font-body:");
      expect(applyThemeOp(inter, { op: "removeFont", family: "Inter" })).not.toContain("@import");
      expect(() => applyThemeOp(inter, { op: "bogus" } as unknown as ThemeOp)).toThrow(SourceError);
    });
  });

  describe("routes", () => {
    it("reads the theme", async () => {
      const body = await (await get()).json();
      expect(body.file).toBe("theme.css");
      expect(body.exists).toBe(true);
      expect(body.tokens["--color-accent"]).toBe("#1a56db");
    });

    it("writes through the site so undo restores the theme", async () => {
      const response = await post({ op: "set", tokens: { "--color-accent": "#ff0000" }, page: "index.html" });
      const body = await response.json();
      expect(body.changed).toEqual(["theme.css"]);
      expect(body.tokens["--color-accent"]).toBe("#ff0000");
      expect(await site.read("theme.css")).toBe(themeCss().replace("#1a56db", "#ff0000"));
      expect(await site.undo()).toEqual({ file: "index.html", hash: expect.any(String) });
      expect(await site.read("theme.css")).toBe(themeCss());
    });

    it("creates and links a theme for a site without one", async () => {
      await site.commit("x", { "theme.css": null, "index.html": (await site.read("index.html")).replace(`<link rel="stylesheet" href="theme.css">\n`, "") });
      expect((await (await get()).json()).exists).toBe(false);
      const body = await (await post({ op: "set", tokens: { "--gap": "8px" } })).json();
      expect(body.changed).toEqual(["theme.css", "index.html"]);
      expect(await site.read("theme.css")).toBe(":root {\n  --gap: 8px;\n}\n");
      expect(await site.read("index.html")).toContain(`<link rel="stylesheet" href="site.css">\n<link rel="stylesheet" href="theme.css">`);
    });

    it("reads and writes the tokens of the page's look", async () => {
      await site.commit("x", {
        "theme.css": `:root {\n  --gap: 4px;\n}\n\n[data-theme="classic"] {\n  --color-accent: #5199a8;\n}\n`,
        "index.html": (await site.read("index.html")).replace("<body>", `<body data-theme="classic">`),
      });
      const read = await (await get("index.html")).json();
      expect(read.scope).toBe("classic");
      expect(read.tokens).toEqual({ "--gap": "4px", "--color-accent": "#5199a8" });
      expect((await (await get()).json()).scope).toBeNull();
      expect((await (await get("missing.html")).json()).scope).toBeNull();
      const body = await (await post({ op: "set", tokens: { "--color-accent": "#000" }, page: "index.html" })).json();
      expect(body.tokens["--color-accent"]).toBe("#000");
      expect(await site.read("theme.css")).toBe(`:root {\n  --gap: 4px;\n}\n\n[data-theme="classic"] {\n  --color-accent: #000;\n}\n`);
      expect(applyThemeOp(":root {\n}\n", { op: "font", token: "--font-body", family: "Georgia" }, "classic")).toBe(`:root {\n}\n\n[data-theme="classic"] {\n  --font-body: "Georgia", sans-serif;\n}\n`);
      expect(applyThemeOp(`[data-theme="a"] {\n  --font-body: "Georgia", sans-serif;\n}\n`, { op: "font", token: "--font-body", family: null }, "a")).toBe(`[data-theme="a"] {\n}\n`);
    });

    it("answers 409 for bad input", async () => {
      const response = await post({ op: "set", tokens: { "--a": "x; } body {" } });
      expect(response.status).toBe(409);
      expect((await post({ op: "nope" })).status).toBe(409);
      expect(await site.read("theme.css")).toBe(themeCss());
    });

    it("rethrows unexpected errors", async () => {
      expect(post({ op: "set", tokens: null })).rejects.toThrow();
    });
  });
});
