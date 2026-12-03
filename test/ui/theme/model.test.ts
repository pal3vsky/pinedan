import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { Window } from "happy-dom";
import { commands, runCommand } from "../../../src/ui/commands.ts";
import {
  applyTheme,
  closeTheme,
  computedToken,
  fallbackFor,
  firstFamily,
  fontChoice,
  hexColor,
  isGoogleFont,
  openTheme,
  refreshTheme,
  pixels,
  resolvedPixels,
  previewToken,
  refreshStylesheet,
  registerTheme,
  setFont,
  setTokens,
  spacingOf,
  spacingScales,
  spacingTokens,
  theme,
  themeApi,
  themeLink,
  themeOpen,
  toggleTheme,
  tokenValue,
  type ThemeHost,
} from "../../../src/ui/theme/model.ts";

function page(head = `<link rel="stylesheet" href="../site.css"><link rel="stylesheet" href="../theme.css">`): Document {
  const window = new Window({ url: "http://localhost:9/work/a.html", settings: { disableCSSFileLoading: true } });
  const document = window.document as unknown as Document;
  document.head.innerHTML = head;
  return document;
}

const realFetch = globalThis.fetch;
let calls: { url: string; init?: RequestInit }[] = [];
let replies: Response[] = [];
let host: ThemeHost & { said: [string, boolean | undefined][]; reloads: number; saves: number };
let frame: Document | null;

function reply(body: unknown, status = 200) {
  replies.push(Response.json(body, { status }));
}

beforeEach(() => {
  calls = [];
  replies = [];
  frame = page();
  globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return replies.shift()!;
  }) as unknown as typeof fetch;
  host = {
    said: [],
    reloads: 0,
    saves: 0,
    document: () => frame,
    file: () => "work/a.html",
    say: (text, error) => void host.said.push([text, error]),
    reload: () => void host.reloads++,
    saved: () => void host.saves++,
  };
  commands.value = [];
  registerTheme(host);
  theme.value = null;
  themeOpen.value = false;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const sample = { tokens: { "--color-accent": "#1a56db" }, fonts: [{ family: "Lora", source: "google" }], file: "theme.css", exists: true };

describe("model.ts", () => {
  describe("hexColor", () => {
    it("turns css colours into what a colour input accepts", () => {
      expect(hexColor("#FFF")).toBe("#ffffff");
      expect(hexColor("#abcd")).toBe("#aabbcc");
      expect(hexColor("#1a56db")).toBe("#1a56db");
      expect(hexColor("#1a56dbff")).toBe("#1a56db");
      expect(hexColor("rgb(255, 0, 300)")).toBe("#ff00ff");
      expect(hexColor("rgba(1 2 3 / 50%)")).toBe("#010203");
      expect(hexColor("white")).toBe("#ffffff");
      expect(hexColor("var(--x)")).toBe("#000000");
      expect(hexColor(undefined)).toBe("#000000");
    });
  });

  describe("pixels", () => {
    it("reads plain pixel values only", () => {
      expect(pixels("1100px")).toBe(1100);
      expect(pixels(" 12.5px ")).toBe(12.5);
      expect(pixels("clamp(1px, 2vw, 3px)")).toBeNull();
      expect(pixels(undefined)).toBeNull();
    });
  });

  describe("spacingOf", () => {
    it("names the spacing preset in use", () => {
      expect(spacingOf({})).toBe("normal");
      expect(spacingOf(spacingScales.tight)).toBe("tight");
      expect(spacingOf(spacingScales.roomy)).toBe("roomy");
      expect(spacingOf({ "--space-1": "3px" })).toBe("custom");
    });
  });

  describe("spacingTokens", () => {
    it("writes a preset or removes the overrides for normal", () => {
      expect(spacingTokens("tight")).toEqual(spacingScales.tight);
      expect(Object.values(spacingTokens("normal"))).toEqual([null, null, null, null, null, null]);
    });
  });

  describe("firstFamily", () => {
    it("returns the first family without quotes", () => {
      expect(firstFamily(`"Open Sans", sans-serif`)).toBe("Open Sans");
      expect(firstFamily(` 'Lora' ,serif`)).toBe("Lora");
      expect(firstFamily("")).toBe("");
    });
  });

  describe("fontChoice", () => {
    it("maps a token value onto the font menu", () => {
      expect(fontChoice(undefined)).toEqual({ pick: "default", family: "" });
      expect(fontChoice("var(--font-body)")).toEqual({ pick: "default", family: "" });
      expect(fontChoice("system-ui, sans-serif")).toEqual({ pick: "default", family: "" });
      expect(fontChoice(`"lora", serif`)).toEqual({ pick: "Lora", family: "Lora" });
      expect(fontChoice(`"Nunito", sans-serif`)).toEqual({ pick: "other", family: "Nunito" });
    });
  });

  describe("fallbackFor", () => {
    it("uses the curated category or sans-serif", () => {
      expect(fallbackFor("Lora")).toBe("serif");
      expect(fallbackFor("Nunito")).toBe("sans-serif");
    });
  });

  describe("isGoogleFont", () => {
    it("knows curated families and ones the theme already loads from google", () => {
      expect(isGoogleFont("Inter", [])).toBe(true);
      expect(isGoogleFont("nunito", [{ family: "Nunito", source: "google" }])).toBe(true);
      expect(isGoogleFont("Mine", [{ family: "Mine", source: "face" }])).toBe(false);
    });
  });

  describe("themeLink", () => {
    it("finds the site-root theme stylesheet", () => {
      expect(themeLink(frame!)?.getAttribute("href")).toBe("../theme.css");
      expect(themeLink(page(`<link rel="stylesheet" href="theme.css">`))).toBeNull();
    });
  });

  describe("refreshStylesheet", () => {
    it("swaps the theme link for a cache-busted copy", async () => {
      expect(await refreshStylesheet(frame!, 3)).toBe(true);
      const links = [...frame!.querySelectorAll("link")].map((link) => link.href);
      expect(links).toEqual(["http://localhost:9/site.css", "http://localhost:9/theme.css?v=3"]);
      expect(await refreshStylesheet(page(""), 4)).toBe(false);
    });
  });

  describe("tokenValue", () => {
    it("prefers the theme's own value and falls back to the page", () => {
      frame!.documentElement.style.setProperty("--gap", "9px");
      expect(computedToken("--gap")).toBe("9px");
      theme.value = { ...sample, tokens: { "--gap": "4px" } } as never;
      expect(tokenValue("--gap")).toBe("4px");
      expect(tokenValue("--max-width")).toBe("");
      frame = null;
      expect(computedToken("--gap")).toBe("");
    });
  });

  describe("resolvedPixels", () => {
    it("measures a token as a width and cleans up after itself", () => {
      frame!.documentElement.style.setProperty("--gap", "12px");
      expect(resolvedPixels("--gap")).toBe(12);
      expect(frame!.body.children.length).toBe(0);
      expect(resolvedPixels("--nope")).toBeNull();
      frame = null;
      expect(resolvedPixels("--gap")).toBeNull();
    });
  });

  describe("previewToken", () => {
    it("sets the token on the page until the next save", async () => {
      previewToken("--color-accent", "#ff0000");
      expect(frame!.documentElement.style.getPropertyValue("--color-accent")).toBe("#ff0000");
      reply({ ...sample, changed: [] });
      await setTokens({ "--color-accent": "#1a56db" });
      expect(frame!.documentElement.hasAttribute("style")).toBe(false);
      frame = null;
      previewToken("--a", "1");
    });
  });

  describe("previewToken scopes", () => {
    it("previews and reads tokens on the body when the page has a look", async () => {
      theme.value = { ...sample, scope: "classic" } as never;
      previewToken("--gap", "7px");
      expect(frame!.body.style.getPropertyValue("--gap")).toBe("7px");
      expect(frame!.documentElement.hasAttribute("style")).toBe(false);
      expect(computedToken("--gap")).toBe("7px");
      reply({ ...sample, scope: "classic", changed: [] });
      await setTokens({ "--gap": "7px" });
      expect(frame!.body.hasAttribute("style")).toBe(false);
    });
  });

  describe("openTheme", () => {
    it("opens the panel and loads the theme", async () => {
      reply(sample);
      await openTheme();
      expect(themeOpen.value).toBe(true);
      expect(theme.value).toEqual(sample as never);
    });

    it("reports a failed load", async () => {
      reply({ error: "nope" }, 409);
      await openTheme();
      expect(host.said).toEqual([["nope", true]]);
    });
  });

  describe("refreshTheme", () => {
    it("reloads the values while the panel is open", async () => {
      themeOpen.value = true;
      theme.value = { ...sample, tokens: {} } as never;
      reply(sample);
      await refreshTheme();
      expect(theme.value).toEqual(sample as never);
    });

    it("does nothing while the panel is closed", async () => {
      await refreshTheme();
      expect(calls).toEqual([]);
    });

    it("reports a failed reload", async () => {
      themeOpen.value = true;
      reply({ error: "gone" }, 500);
      await refreshTheme();
      expect(host.said).toEqual([["gone", true]]);
    });
  });

  describe("toggleTheme", () => {
    it("opens and closes", async () => {
      reply(sample);
      toggleTheme();
      expect(themeOpen.value).toBe(true);
      toggleTheme();
      expect(themeOpen.value).toBe(false);
      themeOpen.value = true;
      closeTheme();
      expect(themeOpen.value).toBe(false);
    });
  });

  describe("registerTheme", () => {
    it("adds a Theme… command that opens the panel", () => {
      reply(sample);
      expect(commands.value.map((command) => command.title)).toEqual(["Theme…"]);
      runCommand("theme.open");
      expect(themeOpen.value).toBe(true);
    });
  });

  describe("applyTheme", () => {
    it("posts the op with the current page and refreshes the stylesheet in place", async () => {
      reply({ ...sample, changed: ["theme.css"] });
      await applyTheme({ op: "set", tokens: { "--gap": "8px" } });
      expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({ op: "set", tokens: { "--gap": "8px" }, page: "work/a.html" });
      expect(calls[0]!.init!.method).toBe("POST");
      expect(host.saves).toBe(1);
      expect(host.reloads).toBe(0);
      expect(frame!.querySelector<HTMLLinkElement>('link[href*="theme.css?v="]')).not.toBeNull();
    });

    it("reloads when pages were linked or the page has no theme link", async () => {
      reply({ ...sample, changed: ["theme.css", "work/a.html"] });
      await applyTheme({ op: "set", tokens: {} });
      frame = page("");
      reply({ ...sample, changed: ["theme.css"] });
      await applyTheme({ op: "set", tokens: {} });
      frame = null;
      reply({ ...sample, changed: [] });
      await applyTheme({ op: "set", tokens: {} });
      expect(host.reloads).toBe(3);
    });

    it("reports failures and drops the preview", async () => {
      previewToken("--gap", "3px");
      reply({ error: "not a usable value" }, 409);
      await applyTheme({ op: "set", tokens: { "--gap": "x;" } });
      expect(host.said).toEqual([["not a usable value", true]]);
      expect(frame!.documentElement.style.getPropertyValue("--gap")).toBe("");
      frame = null;
      replies.push(new Response("boom", { status: 500, statusText: "Server Error" }));
      await applyTheme({ op: "set", tokens: {} });
      expect(host.said.at(-1)).toEqual(["Server Error", true]);
    });
  });

  describe("setFont", () => {
    it("loads curated and known google fonts, and resets with null", async () => {
      theme.value = sample as never;
      for (let i = 0; i < 3; i++) reply({ ...sample, changed: [] });
      await setFont("--font-heading", "Lora");
      await setFont("--font-body", "Georgia", false);
      await setFont("--font-body", null);
      expect(calls.map((call) => JSON.parse(String(call.init!.body)))).toEqual([
        { op: "font", token: "--font-heading", family: "Lora", fallback: "serif", google: true, weights: [400, 700], page: "work/a.html" },
        { op: "font", token: "--font-body", family: "Georgia", fallback: "sans-serif", google: false, weights: [400, 700], page: "work/a.html" },
        { op: "font", token: "--font-body", family: null, page: "work/a.html" },
      ]);
    });

    it("treats unknown families as local when there is no theme yet", async () => {
      reply({ ...sample, changed: [] });
      await setFont("--font-body", "Nunito");
      expect(JSON.parse(String(calls[0]!.init!.body)).google).toBe(false);
    });
  });

  describe("themeApi", () => {
    it("reads the theme from the api", async () => {
      reply(sample);
      expect(await themeApi.read()).toEqual(sample as never);
      expect(calls[0]!.url).toBe("/__pinedan/api/theme");
    });

    it("asks for the page's look when given the page", async () => {
      reply(sample);
      await themeApi.read("work/a b.html");
      expect(calls[0]!.url).toBe("/__pinedan/api/theme?page=work%2Fa%20b.html");
    });
  });
});
