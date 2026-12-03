import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { adoptPage, defaultSteps, pageLook, type AdoptStep, type StepKind } from "../core/adopt.ts";
import { Site } from "../core/site.ts";
import { ensureTheme, themeFile } from "../core/theme.ts";
import { ScaffoldError } from "./scaffold.ts";
import { kitFiles, kitSource } from "./templates.ts";

export type AdoptSiteOptions = { plan?: boolean; dropLegacyCss?: boolean; theme?: string };

export type PageAdoption = { file: string; steps: AdoptStep[] };

export type SiteAdoption = { pages: PageAdoption[]; written: string[] };

export type AdoptArgs = { dir: string } & AdoptSiteOptions;

export const themesDir = join(import.meta.dir, "themes");

export function parseAdoptArgs(args: string[]): AdoptArgs {
  const at = args.indexOf("--theme");
  const theme = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && (theme === undefined || theme.startsWith("--"))) throw new ScaffoldError("--theme needs a name or a .css file");
  const rest = at === -1 ? args : args.filter((_, i) => i !== at && i !== at + 1);
  const unknown = rest.find((arg) => arg.startsWith("--") && arg !== "--plan" && arg !== "--drop-legacy-css");
  const dir = rest.find((arg) => !arg.startsWith("--"));
  if (unknown || !dir) throw new ScaffoldError("usage: pinedan adopt <siteDir> [--plan] [--drop-legacy-css] [--theme <name|file.css>]");
  return { dir, plan: rest.includes("--plan"), dropLegacyCss: rest.includes("--drop-legacy-css"), ...(theme ? { theme } : {}) };
}

export async function themeSeed(theme: string): Promise<string> {
  const path = theme.endsWith(".css") ? resolve(theme) : join(themesDir, `${theme}.css`);
  const file = Bun.file(path);
  if (!(await file.exists())) throw new ScaffoldError(`no theme ${theme}`);
  return file.text();
}

function stepsFor(looks: Set<string>, dropLegacyCss: boolean): StepKind[] {
  return [...defaultSteps, ...(looks.size > 1 ? (["look"] as const) : []), ...(dropLegacyCss ? (["legacy-css"] as const) : [])];
}

export async function adoptSite(dir: string, { plan = false, dropLegacyCss = false, theme }: AdoptSiteOptions = {}): Promise<SiteAdoption> {
  const root = resolve(dir);
  if (!(await isDirectory(root))) throw new ScaffoldError(`${dir} does not exist`);
  const site = new Site(root);
  const files = await site.pages();
  const sources = Object.fromEntries(await Promise.all(files.map(async (file) => [file, await site.read(file)] as const)));
  const looks = new Set(files.map((file) => pageLook(sources[file]!, file)).filter((look): look is string => look !== null));
  const steps = stepsFor(looks, dropLegacyCss);
  const pages = files.map((file) => ({ file, ...adoptPage(sources[file]!, { file, steps }) }));
  const result = { pages: pages.map(({ file, steps }) => ({ file, steps })), written: [] as string[] };
  if (plan) return result;
  const changed = Object.fromEntries(pages.filter(({ file, html }) => html !== sources[file]).map(({ file, html }) => [file, html]));
  for (const file of kitFiles) changed[file] = await kitSource(file);
  const written = await site.commit("adopt", changed);
  const seeded = !(await Bun.file(site.resolve(themeFile)).exists()) && theme ? await themeSeed(theme) : null;
  const themed = await ensureTheme(site, { edit: (css) => seeded ?? css, page: themeFile });
  return { ...result, written: [...new Set([...written, ...themed])].sort() };
}

function isDirectory(path: string): Promise<boolean> {
  return stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );
}

export function describeAdoption({ pages, written }: SiteAdoption, plan: boolean): string[] {
  const lines: string[] = [];
  for (const { file, steps } of pages) {
    lines.push(`${file}: ${steps.length ? `${steps.length} step${steps.length === 1 ? "" : "s"}` : "nothing to adopt"}`);
    for (const step of steps) lines.push(`  ${step.kind.padEnd(10)} ${step.description}`);
  }
  const total = pages.reduce((sum, page) => sum + page.steps.length, 0);
  lines.push("");
  if (plan) lines.push(`plan: ${total} step${total === 1 ? "" : "s"} on ${pages.filter((page) => page.steps.length).length} page(s); nothing written`);
  else lines.push(written.length ? `wrote ${written.join(", ")}` : "nothing changed");
  return lines;
}
