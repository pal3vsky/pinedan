import { describe, expect, it } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Site } from "../../src/core/site.ts";
import { SourceError } from "../../src/core/source.ts";
import {
  blankTheme,
  ensureTheme,
  firstFamily,
  fontValue,
  googleParam,
  googleUrl,
  linkTheme,
  pageScope,
  pruneFonts,
  readTheme,
  removeFont,
  setGoogleFont,
  setToken,
  setTokens,
  scopeSelector,
} from "../../src/core/theme.ts";
import { themeCss } from "../../src/kit/templates.ts";

const classic = `@import url("https://fonts.googleapis.com/css2?family=Oxygen:wght@400;700&family=Raleway:ital,wght@0,400;0,700;1,400&display=swap");
/* Dan's colours */
:root {
    --font-body: "Raleway", sans-serif;   /* body copy */
    --font-heading: "Oxygen", sans-serif;
    --color-accent: #5199a8
}
body { line-height: 1.2; }
@media (prefers-color-scheme: dark) {
  :root { --color-accent: #000; }
}
`;

const looks = `:root {
  --color-bg: #fff;
}

[data-theme="classic"] {
  --color-accent: #5199a8;
}

[data-theme='benslop'] {
  --color-accent: #111;
}

[data-theme="classic"] {
  padding-bottom: 100px;
  & a { --color-accent: red; color: var(--color-accent); }
}
`;

describe("theme.ts", () => {
  describe("scopeSelector", () => {
    it("selects the pages marked with that look", () => {
      expect(scopeSelector("classic")).toBe(`[data-theme="classic"]`);
    });
  });

  describe("pageScope", () => {
    it("reads the look from the page's body", () => {
      expect(pageScope(`<html><head></head><body data-theme="benslop"><p>x</p></body></html>`)).toBe("benslop");
      expect(pageScope(`<html><head></head><body><p>x</p></body></html>`)).toBeNull();
      expect(pageScope(`<p>x</p>`)).toBeNull();
    });
  });

  describe("readTheme scopes", () => {
    it("lays the scope's tokens over the root tokens and skips rules with nested blocks", () => {
      expect(readTheme(looks).tokens).toEqual({ "--color-bg": "#fff" });
      expect(readTheme(looks, "classic").tokens).toEqual({ "--color-bg": "#fff", "--color-accent": "#5199a8" });
      expect(readTheme(looks, "benslop").tokens).toEqual({ "--color-bg": "#fff", "--color-accent": "#111" });
      expect(readTheme(looks, "other").tokens).toEqual({ "--color-bg": "#fff" });
    });
  });

  describe("setToken scopes", () => {
    it("changes and removes a token inside its scope only", () => {
      expect(setToken(looks, "--color-accent", "#000", "classic")).toBe(looks.replace("#5199a8", "#000"));
      expect(setToken(looks, "--color-accent", "#000", "benslop")).toBe(looks.replace("#111", "#000"));
      expect(setToken(looks, "--color-accent", null, "classic")).toBe(looks.replace("  --color-accent: #5199a8;\n", ""));
    });

    it("adds new tokens to the scope's token rule, or a new scoped rule", () => {
      expect(setToken(looks, "--gap", "10px", "classic")).toBe(looks.replace("--color-accent: #5199a8;", "--color-accent: #5199a8;\n  --gap: 10px;"));
      expect(setToken(looks, "--gap", "10px", "fresh")).toBe(`${looks}\n[data-theme="fresh"] {\n  --gap: 10px;\n}\n`);
      expect(setTokens(":root {\n}\n", { "--gap": "1px" }, "a")).toBe(`:root {\n}\n\n[data-theme="a"] {\n  --gap: 1px;\n}\n`);
    });

    it("refuses scope names that are not plain words", () => {
      expect(() => setToken(looks, "--gap", "1px", `x"] body { color: red } [x="`)).toThrow("not a theme scope");
    });
  });

  describe("readTheme", () => {
    it("reads the tokens of a scaffolded theme", () => {
      const theme = readTheme(themeCss());
      expect(theme.tokens["--color-accent"]).toBe("#1a56db");
      expect(theme.tokens["--font-heading"]).toBe("var(--font-body)");
      expect(theme.fonts).toEqual([{ family: "system-ui", source: "system" }]);
    });

    it("ignores tokens inside media queries and reads google families from one url", () => {
      const theme = readTheme(classic);
      expect(theme.tokens).toEqual({ "--font-body": `"Raleway", sans-serif`, "--font-heading": `"Oxygen", sans-serif`, "--color-accent": "#5199a8" });
      expect(theme.fonts.map(({ family, source }) => [family, source])).toEqual([
        ["Oxygen", "google"],
        ["Raleway", "google"],
      ]);
    });

    it("reads font faces, quoted imports, legacy google urls and later rules winning", () => {
      const css = `@import "https://fonts.googleapis.com/css?family=Open+Sans:400|Lato";
@import url(local.css);
@font-face { font-family: "Mine"; src: url("fonts/mine.woff2") format("woff2"); }
@font-face { font-family: Other; }
@font-face { src: url(x.woff2); }
:root { --font-body: Mine, serif; --gap: 4px; }
:root { --gap: 8px; --font-heading: Georgia, serif; }`;
      const theme = readTheme(css);
      expect(theme.tokens["--gap"]).toBe("8px");
      expect(theme.fonts).toEqual([
        { family: "Open Sans", source: "google", url: "https://fonts.googleapis.com/css?family=Open+Sans:400|Lato" },
        { family: "Lato", source: "google", url: "https://fonts.googleapis.com/css?family=Open+Sans:400|Lato" },
        { family: "Mine", source: "face", url: "fonts/mine.woff2" },
        { family: "Other", source: "face" },
        { family: "Georgia", source: "system" },
      ]);
    });

    it("survives comments, strings and unterminated input", () => {
      const css = `:root { --a: "x;}"; /* --b: 1; */ --c: url(a;b) }\n/* open`;
      expect(readTheme(css).tokens).toEqual({ "--a": `"x;}"`, "--c": "url(a;b)" });
      expect(readTheme(`:root { --a: 'it\\'s`).tokens).toEqual({ "--a": `'it\\'s` });
      expect(readTheme(`:root { --a: 1; } } :root { --b: 2;`).tokens).toEqual({ "--a": "1", "--b": "2" });
    });
  });

  describe("firstFamily", () => {
    it("returns the first family without quotes", () => {
      expect(firstFamily(`"Open Sans", sans-serif`)).toBe("Open Sans");
      expect(firstFamily(`'Lora',serif`)).toBe("Lora");
      expect(firstFamily(`system-ui, sans-serif`)).toBe("system-ui");
      expect(firstFamily("")).toBe("");
    });
  });

  describe("setToken", () => {
    it("changes only the value, keeping comments and formatting", () => {
      const next = setToken(classic, "--font-body", `"Inter", sans-serif`);
      expect(next).toBe(classic.replace(`"Raleway", sans-serif;   /* body`, `"Inter", sans-serif;   /* body`));
    });

    it("is idempotent", () => {
      const once = setToken(classic, "--gap", "12px");
      expect(setToken(once, "--gap", "12px")).toBe(once);
      expect(setToken(classic, "--color-accent", "#5199a8")).toBe(classic);
    });

    it("adds a declaration with the rule's indentation, closing an unterminated last one", () => {
      const next = setToken(classic, "--gap", "12px");
      expect(next).toContain(`    --color-accent: #5199a8;\n    --gap: 12px;\n}`);
      expect(setToken(":root { --a: 1 }", "--b", "2")).toBe(":root { --a: 1; --b: 2; }");
      expect(setToken(":root {\n  --a: 1;\n}", "--b", "2")).toBe(":root {\n  --a: 1;\n  --b: 2;\n}");
    });

    it("fills empty or comment-only :root rules", () => {
      expect(setToken(blankTheme, "--a", "1")).toBe(":root {\n  --a: 1;\n}\n");
      expect(setToken(":root {}", "--a", "1")).toBe(":root {\n  --a: 1;\n}");
      expect(setToken(":root {\n  /* tokens */\n}", "--a", "1")).toBe(":root {\n  /* tokens */\n  --a: 1;\n}");
      expect(setToken(":root{\n--b:2;\n}", "--a", "1")).toBe(":root{\n--b:2;\n  --a: 1;\n}");
    });

    it("adds a :root rule when there is none", () => {
      expect(setToken("body { margin: 0; }", "--a", "1")).toBe("body { margin: 0; }\n\n:root {\n  --a: 1;\n}\n");
      expect(setToken("body {}\n", "--a", "1")).toBe("body {}\n\n:root {\n  --a: 1;\n}\n");
      expect(setToken("", "--a", "1")).toBe(":root {\n  --a: 1;\n}\n");
      expect(setToken("@media print { :root { --a: 0; } }\n", "--a", "1")).toEndWith(":root {\n  --a: 1;\n}\n");
    });

    it("removes a declaration with its line, or inline", () => {
      expect(setToken(classic, "--font-heading", null)).toBe(classic.replace(`    --font-heading: "Oxygen", sans-serif;\n`, ""));
      expect(setToken(":root { --a: 1; --b: 2; }", "--b", null)).toBe(":root { --a: 1; }");
      expect(setToken(classic, "--nope", null)).toBe(classic);
    });

    it("rejects bad names and values", () => {
      expect(() => setToken(classic, "color", "red")).toThrow(SourceError);
      for (const value of ["red; } body { color: blue", "", "url(x", "a)", "x /* y */", `"open`, "a\nb", "{}"]) expect(() => setToken(classic, "--a", value)).toThrow(SourceError);
      expect(setToken(":root {}", "--a", `"a;b"`)).toContain(`--a: "a;b";`);
    });
  });

  describe("setTokens", () => {
    it("applies several tokens in order", () => {
      expect(setTokens(":root {\n  --a: 1;\n}\n", { "--a": null, "--b": "2" })).toBe(":root {\n  --b: 2;\n}\n");
    });
  });

  describe("googleParam", () => {
    it("joins words with + and sorts unique weights", () => {
      expect(googleParam("Open  Sans", [700, 400, 700])).toBe("family=Open+Sans:wght@400;700");
      expect(googleParam("Inter")).toBe("family=Inter");
      expect(googleUrl("Inter", [400])).toBe("https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap");
    });
  });

  describe("setGoogleFont", () => {
    it("puts the first import at the top with a blank line", () => {
      expect(setGoogleFont(themeCss(), "Inter", [400, 700])).toBe(`@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap");\n\n${themeCss()}`);
      expect(setGoogleFont("", "Inter")).toBe(`@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap");\n`);
      expect(setGoogleFont("\n:root {}", "Inter", [])).toBe(`@import url("https://fonts.googleapis.com/css2?family=Inter&display=swap");\n\n:root {}`);
    });

    it("goes after a @charset or the last import", () => {
      expect(setGoogleFont(`@charset "utf-8";\n:root {}`, "Inter", [400])).toBe(`@charset "utf-8";\n@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap");\n:root {}`);
      expect(setGoogleFont(classic, "Lora", [400])).toBe(classic.replace("swap\");\n", `swap");\n@import url("https://fonts.googleapis.com/css2?family=Lora:wght@400&display=swap");\n`));
    });

    it("rewrites only its family inside an existing url and is idempotent", () => {
      const next = setGoogleFont(classic, "oxygen", [300]);
      expect(next).toBe(classic.replace("family=Oxygen:wght@400;700&", "family=Oxygen:wght@300&"));
      expect(setGoogleFont(classic, "Oxygen", [400, 700])).toBe(classic);
    });

    it("rejects names that are not font names", () => {
      expect(() => setGoogleFont(classic, `x"); body{`, [400])).toThrow(SourceError);
    });
  });

  describe("removeFont", () => {
    it("removes a family from a shared url, then the whole import", () => {
      const once = removeFont(classic, "Oxygen");
      expect(once).toBe(classic.replace("family=Oxygen:wght@400;700&", ""));
      expect(removeFont(once, "raleway")).toBe(classic.slice(classic.indexOf("\n") + 1));
    });

    it("removes legacy pipe-separated families and font faces", () => {
      expect(removeFont(`@import "https://fonts.googleapis.com/css?family=Open+Sans|Lato";`, "Lato")).toBe(`@import "https://fonts.googleapis.com/css?family=Open+Sans";`);
      const face = `@font-face {\n  font-family: "Mine";\n  src: url(m.woff2);\n}\n:root {}\n`;
      expect(removeFont(face, "mine")).toBe(":root {}\n");
      expect(removeFont(face, "Other")).toBe(face);
    });
  });

  describe("pruneFonts", () => {
    it("drops google families nothing mentions any more", () => {
      const css = setGoogleFont(setToken(classic, "--font-heading", `"Inter", sans-serif`), "Inter", [400]);
      expect(pruneFonts(css)).toBe(css.replace("family=Oxygen:wght@400;700&", ""));
      expect(pruneFonts(classic)).toBe(classic);
    });
  });

  describe("fontValue", () => {
    it("quotes a family and adds a fallback, leaving generic names bare", () => {
      expect(fontValue("Open Sans")).toBe(`"Open Sans", sans-serif`);
      expect(fontValue("Lora", "serif")).toBe(`"Lora", serif`);
      expect(fontValue("system-ui")).toBe("system-ui");
      expect(() => fontValue(`a"b`)).toThrow(SourceError);
    });
  });

  describe("linkTheme", () => {
    it("links theme.css on its own line right after site.css", () => {
      const html = `<html><head>\n  <link rel="stylesheet" href="../site.css">\n</head><body></body></html>`;
      expect(linkTheme(html, "work/a.html")).toBe(`<html><head>\n  <link rel="stylesheet" href="../site.css">\n  <link rel="stylesheet" href="../theme.css">\n</head><body></body></html>`);
    });

    it("inlines the link when site.css shares its line", () => {
      expect(linkTheme(`<head><link rel="stylesheet" href="site.css"><title>x</title></head>`, "index.html")).toBe(
        `<head><link rel="stylesheet" href="site.css"><link rel="stylesheet" href="theme.css"><title>x</title></head>`,
      );
    });

    it("leaves pages without the kit or already linked alone", () => {
      const linked = `<head><link rel="stylesheet" href="site.css"><link rel="stylesheet" href="theme.css"></head>`;
      expect(linkTheme(linked, "index.html")).toBe(linked);
      expect(linkTheme(`<head><link rel="stylesheet" href="style.css"></head>`, "index.html")).toBe(`<head><link rel="stylesheet" href="style.css"></head>`);
      expect(linkTheme(`<p>site.css</p>`, "index.html")).toBe(`<p>site.css</p>`);
    });
  });

  describe("ensureTheme", () => {
    async function legacySite() {
      const root = await mkdtemp(join(tmpdir(), "pinedan-theme-"));
      await Bun.write(join(root, "index.html"), `<head>\n<link rel="stylesheet" href="site.css">\n</head>`);
      await Bun.write(join(root, "old.html"), `<head>\n<link rel="stylesheet" href="style.css">\n</head>`);
      return new Site(root);
    }

    it("creates theme.css and links it from kit pages as one undoable write", async () => {
      const site = await legacySite();
      expect(await ensureTheme(site)).toEqual(["theme.css", "index.html"]);
      expect(await site.read("theme.css")).toBe(blankTheme);
      expect(await site.read("index.html")).toBe(`<head>\n<link rel="stylesheet" href="site.css">\n<link rel="stylesheet" href="theme.css">\n</head>`);
      expect(await site.read("old.html")).toBe(`<head>\n<link rel="stylesheet" href="style.css">\n</head>`);
      expect(await ensureTheme(site)).toEqual([]);
      await site.undo();
      expect(await Bun.file(site.resolve("theme.css")).exists()).toBe(false);
      expect(await site.read("index.html")).toBe(`<head>\n<link rel="stylesheet" href="site.css">\n</head>`);
    });

    it("applies an edit to an existing theme under the given page", async () => {
      const site = await legacySite();
      await Bun.write(site.resolve("theme.css"), ":root {\n  --gap: 4px;\n}\n");
      await ensureTheme(site, { edit: (css) => setToken(css, "--gap", "8px"), page: "index.html" });
      expect(await site.read("theme.css")).toBe(":root {\n  --gap: 8px;\n}\n");
      expect(await site.undo()).toEqual({ file: "index.html", hash: expect.any(String) });
      expect(await site.read("theme.css")).toBe(":root {\n  --gap: 4px;\n}\n");
    });
  });
});
