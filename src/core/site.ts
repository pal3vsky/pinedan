import { rm } from "node:fs/promises";
import { join, normalize, relative, resolve } from "node:path";
import { SourceError, editAttribute, editTexts, hashSource } from "./source.ts";

export type Edit = Change & { file: string; hash: string };

export type EditResult = { file: string; hash: string };

export type Change =
  | { kind: "texts"; id: number; texts: string[] }
  | { kind: "attribute"; id: number; name: string; value: string | null };

function applyChange(html: string, change: Change): string {
  return change.kind === "texts"
    ? editTexts(html, change.id, change.texts)
    : editAttribute(html, change.id, change.name, change.value);
}

type Write = { file: string; before: string | null; after: string | null };

export class Site {
  readonly root: string;
  private history: { file: string; writes: Write[] }[] = [];

  constructor(root: string) {
    this.root = resolve(root);
  }

  resolve(file: string): string {
    const path = resolve(join(this.root, normalize(file)));
    if (relative(this.root, path).startsWith("..")) throw new SourceError(`outside site: ${file}`);
    return path;
  }

  private async current(file: string): Promise<string | null> {
    const handle = Bun.file(this.resolve(file));
    return (await handle.exists()) ? handle.text() : null;
  }

  private async put(file: string, html: string | null) {
    if (html === null) await rm(this.resolve(file), { force: true });
    else await Bun.write(this.resolve(file), html);
  }

  async commit(file: string, files: Record<string, string | null>): Promise<string[]> {
    const writes: Write[] = [];
    for (const [path, after] of Object.entries(files)) {
      const before = await this.current(path);
      if (before !== after) writes.push({ file: path, before, after });
    }
    for (const write of writes) await this.put(write.file, write.after);
    if (writes.length) this.history.push({ file, writes });
    return writes.map((write) => write.file);
  }

  async transform(file: string, hash: string, edit: (html: string) => string): Promise<EditResult> {
    const before = await this.read(file);
    if (hashSource(before) !== hash) throw new SourceError("file changed on disk, reload the page");
    const after = edit(before);
    await this.commit(file, { [file]: after });
    return { file, hash: hashSource(after) };
  }

  async read(file: string): Promise<string> {
    const handle = Bun.file(this.resolve(file));
    if (!(await handle.exists())) throw new SourceError(`missing: ${file}`);
    return handle.text();
  }

  private async list(pattern: string): Promise<string[]> {
    const files = await Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: this.root }));
    return files.filter((file) => !file.split("/").some((part) => part.startsWith(".") || part === "node_modules")).sort();
  }

  pages(): Promise<string[]> {
    return this.list("**/*.html");
  }

  images(): Promise<string[]> {
    return this.list("**/*.{jpg,jpeg,png,gif,webp,avif,svg}");
  }

  apply(edit: Edit): Promise<EditResult> {
    const { file, hash, ...change } = edit;
    return this.applyAll(file, hash, [change as Change]);
  }

  applyAll(file: string, hash: string, changes: Change[]): Promise<EditResult> {
    return this.transform(file, hash, (html) => changes.reduce(applyChange, html));
  }

  async undo(): Promise<EditResult | null> {
    const last = this.history.pop();
    if (!last) return null;
    for (const write of last.writes) {
      if ((await this.current(write.file)) !== write.after) {
        this.history.length = 0;
        throw new SourceError("file changed on disk, undo history cleared");
      }
    }
    for (const write of last.writes) await this.put(write.file, write.before);
    const primary = await this.current(last.file);
    return { file: last.file, hash: primary === null ? "" : hashSource(primary) };
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  async diff(): Promise<string> {
    const result = await Bun.$`git diff --no-color --relative -- .`.cwd(this.root).quiet().nothrow();
    return result.exitCode === 0 ? result.stdout.toString() : "";
  }
}
