import { signal } from "@preact/signals";
import type { ThemeFont } from "../../core/theme.ts";
import type { ThemeOp, ThemeResponse, ThemeResult } from "../../routes/theme.ts";
import { registerCommand } from "../commands.ts";

export type ThemeHost = {
  document: () => Document | null;
  file: () => string;
  say: (text: string, error?: boolean) => void;
  reload: () => void;
  saved: (result: ThemeResult) => void;
};

export type CuratedFont = { family: string; fallback: string };

export type Spacing = "tight" | "normal" | "roomy" | "custom";

export type FontChoice = { pick: string; family: string };

export const curatedFonts: CuratedFont[] = [
  { family: "Inter", fallback: "sans-serif" },
  { family: "DM Sans", fallback: "sans-serif" },
  { family: "Work Sans", fallback: "sans-serif" },
  { family: "Raleway", fallback: "sans-serif" },
  { family: "Oxygen", fallback: "sans-serif" },
  { family: "Space Grotesk", fallback: "sans-serif" },
  { family: "IBM Plex Sans", fallback: "sans-serif" },
  { family: "Lora", fallback: "serif" },
  { family: "Merriweather", fallback: "serif" },
  { family: "Playfair Display", fallback: "serif" },
  { family: "Source Serif 4", fallback: "serif" },
  { family: "IBM Plex Mono", fallback: "monospace" },
];

export const spacingScales: Record<"tight" | "roomy", Record<string, string>> = {
  tight: { "--space-1": "2px", "--space-2": "4px", "--space-3": "10px", "--space-4": "16px", "--space-5": "clamp(20px, 3vw, 36px)", "--space-6": "clamp(32px, 5vw, 64px)" },
  roomy: { "--space-1": "6px", "--space-2": "12px", "--space-3": "24px", "--space-4": "36px", "--space-5": "clamp(48px, 7vw, 80px)", "--space-6": "clamp(72px, 11vw, 140px)" },
};

export const spaceTokens = ["--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6"];

export const defaultChoice = "default";

export const otherChoice = "other";

export const theme = signal<ThemeResponse | null>(null);

export const themeOpen = signal(false);

let host: ThemeHost | null = null;

let version = 0;

const previewed = new Set<string>();

async function send<T>(init?: RequestInit, page?: string): Promise<T> {
  const response = await fetch(page ? `/__pinedan/api/theme?page=${encodeURIComponent(page)}` : "/__pinedan/api/theme", init);
  if (response.ok) return response.json();
  const { error } = await response.json().catch(() => ({ error: response.statusText }));
  throw new Error(error);
}

export const themeApi = {
  read: (page?: string) => send<ThemeResponse>(undefined, page),
  apply: (op: ThemeOp, page?: string) => send<ThemeResult>({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...op, page }) }),
};

function hex2(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

export function hexColor(value: string | undefined): string {
  const text = value?.trim().toLowerCase() ?? "";
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])[0-9a-f]?$/.exec(text);
  if (short) return `#${short.slice(1, 4).map((digit) => digit + digit).join("")}`;
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(text);
  if (long) return `#${long[1]}`;
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(text);
  if (rgb) return `#${rgb.slice(1, 4).map((part) => hex2(Number(part))).join("")}`;
  if (text === "white") return "#ffffff";
  return "#000000";
}

export function pixels(value: string | undefined): number | null {
  const match = /^(-?[\d.]+)px$/.exec(value?.trim() ?? "");
  return match ? Number(match[1]) : null;
}

export function spacingOf(tokens: Record<string, string>): Spacing {
  if (spaceTokens.every((token) => tokens[token] === undefined)) return "normal";
  const found = (["tight", "roomy"] as const).find((name) => spaceTokens.every((token) => tokens[token] === spacingScales[name][token]));
  return found ?? "custom";
}

export function spacingTokens(choice: Exclude<Spacing, "custom">): Record<string, string | null> {
  return Object.fromEntries(spaceTokens.map((token) => [token, choice === "normal" ? null : spacingScales[choice][token]!]));
}

export function firstFamily(value: string): string {
  return (value.trim().match(/^("[^"]*"|'[^']*'|[^,]+)/)?.[1] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2");
}

export function fontChoice(value: string | undefined): FontChoice {
  const family = value && !value.trim().startsWith("var(") ? firstFamily(value) : "";
  if (!family || family === "system-ui") return { pick: defaultChoice, family: "" };
  const curated = curatedFonts.find((font) => font.family.toLowerCase() === family.toLowerCase());
  return curated ? { pick: curated.family, family: curated.family } : { pick: otherChoice, family };
}

export function fallbackFor(family: string): string {
  return curatedFonts.find((font) => font.family === family)?.fallback ?? "sans-serif";
}

export function isGoogleFont(family: string, fonts: ThemeFont[]): boolean {
  return curatedFonts.some((font) => font.family === family) || fonts.some((font) => font.source === "google" && font.family.toLowerCase() === family.toLowerCase());
}

export function themeLink(document: Document): HTMLLinkElement | null {
  const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')];
  return links.find((link) => new URL(link.href, document.baseURI).pathname === "/theme.css") ?? null;
}

export function refreshStylesheet(document: Document, stamp: number): Promise<boolean> {
  const link = themeLink(document);
  if (!link) return Promise.resolve(false);
  const url = new URL(link.href, document.baseURI);
  url.searchParams.set("v", String(stamp));
  const next = link.cloneNode() as HTMLLinkElement;
  next.href = url.href;
  return new Promise((resolve) => {
    next.onload = next.onerror = () => {
      link.remove();
      resolve(true);
    };
    link.after(next);
  });
}

function tokenHost(document: Document): HTMLElement {
  return (theme.peek()?.scope && document.body) || document.documentElement;
}

export function computedToken(name: string): string {
  const document = host?.document();
  return document?.defaultView?.getComputedStyle(tokenHost(document)).getPropertyValue(name).trim() ?? "";
}

export function resolvedPixels(name: string): number | null {
  const document = host?.document();
  if (!document?.body) return null;
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;width:var(${name})`;
  document.body.append(probe);
  const width = Number.parseFloat(document.defaultView!.getComputedStyle(probe).width);
  probe.remove();
  return Number.isFinite(width) ? Math.round(width) : null;
}

export function tokenValue(name: string): string {
  return theme.value?.tokens[name] ?? computedToken(name);
}

export function previewToken(name: string, value: string) {
  const document = host?.document();
  if (!document?.documentElement) return;
  tokenHost(document).style.setProperty(name, value);
  previewed.add(name);
}

function clearPreview(document: Document) {
  for (const element of [document.documentElement, document.body]) {
    if (!element) continue;
    for (const name of previewed) element.style.removeProperty(name);
    if (!element.getAttribute("style")) element.removeAttribute("style");
  }
  previewed.clear();
}

export async function openTheme() {
  theme.value = null;
  themeOpen.value = true;
  try {
    theme.value = await themeApi.read(host?.file());
  } catch (error) {
    host?.say((error as Error).message, true);
  }
}

export async function refreshTheme() {
  if (!themeOpen.peek()) return;
  try {
    theme.value = await themeApi.read();
  } catch (error) {
    host?.say((error as Error).message, true);
  }
}

export function closeTheme() {
  themeOpen.value = false;
}

export function toggleTheme() {
  if (themeOpen.peek()) closeTheme();
  else void openTheme();
}

export async function applyTheme(op: ThemeOp): Promise<void> {
  if (!host) return;
  const current = host;
  try {
    const result = await themeApi.apply(op, current.file());
    theme.value = result;
    current.saved(result);
    const document = current.document();
    if (result.changed.some((file) => file !== result.file) || !document) current.reload();
    else if (result.changed.length) {
      const swapped = await refreshStylesheet(document, ++version);
      if (swapped) clearPreview(document);
      else current.reload();
    } else clearPreview(document);
  } catch (error) {
    const document = current.document();
    if (document) clearPreview(document);
    current.say((error as Error).message, true);
  }
}

export function setTokens(tokens: Record<string, string | null>) {
  return applyTheme({ op: "set", tokens });
}

export function setFont(token: string, family: string | null, google?: boolean) {
  if (family === null) return applyTheme({ op: "font", token, family: null });
  return applyTheme({ op: "font", token, family, fallback: fallbackFor(family), google: google ?? isGoogleFont(family, theme.peek()?.fonts ?? []), weights: [400, 700] });
}

export function registerTheme(next: ThemeHost): () => void {
  host = next;
  return registerCommand({
    id: "theme.open",
    title: "Theme…",
    section: "Site",
    keywords: ["colours", "colors", "fonts", "typeface", "width", "spacing", "style", "look"],
    run: openTheme,
  });
}
