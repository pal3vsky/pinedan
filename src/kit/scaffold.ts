import { mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { blankSite, kitFiles, kitSource } from "./templates.ts";

export class ScaffoldError extends Error {}

export type Created = { root: string; files: string[]; git: "initialized" | "existing" };

export type KitChange = { file: string; status: "created" | "updated" | "unchanged" };

async function entries(dir: string): Promise<string[] | null> {
  try {
    return await readdir(dir);
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return null;
    throw error;
  }
}

async function insideRepo(dir: string): Promise<boolean> {
  const result = await Bun.$`git rev-parse --is-inside-work-tree`.cwd(dir).quiet().nothrow();
  return result.exitCode === 0 && result.stdout.toString().trim() === "true";
}

export async function createSite(dir: string, name?: string): Promise<Created> {
  const root = resolve(dir);
  const existing = await entries(root);
  if (existing?.length) throw new ScaffoldError(`${dir} is not empty`);
  await mkdir(root, { recursive: true });
  const files = await blankSite(name);
  for (const [file, content] of Object.entries(files)) await Bun.write(join(root, file), content);
  const git = (await insideRepo(root)) ? "existing" : "initialized";
  if (git === "initialized") await Bun.$`git init --quiet`.cwd(root).quiet();
  return { root, files: Object.keys(files), git };
}

export async function updateKit(dir: string): Promise<KitChange[]> {
  const root = resolve(dir);
  if ((await entries(root)) === null) throw new ScaffoldError(`${dir} does not exist`);
  const changes: KitChange[] = [];
  for (const file of kitFiles) {
    const target = Bun.file(join(root, file));
    const next = await kitSource(file);
    const before = (await target.exists()) ? await target.text() : null;
    if (before !== next) await Bun.write(target, next);
    changes.push({ file, status: before === null ? "created" : before === next ? "unchanged" : "updated" });
  }
  return changes;
}

export function parseNewArgs(args: string[]): { dir: string; name?: string } {
  const at = args.indexOf("--name");
  const name = at === -1 ? undefined : args[at + 1];
  if (at !== -1 && (name === undefined || name.startsWith("--"))) throw new ScaffoldError("--name needs a value");
  const rest = at === -1 ? args : args.filter((_, i) => i !== at && i !== at + 1);
  const dir = rest.find((arg) => !arg.startsWith("--"));
  if (!dir) throw new ScaffoldError("usage: pinedan new <dir> [--name \"Site Name\"]");
  return { dir, name };
}
