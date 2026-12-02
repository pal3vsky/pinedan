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

export class Site {
  readonly root: string;
  private history: { file: string; before: string; after: string }[] = [];

  constructor(root: string) {
    this.root = resolve(root);
  }

  resolve(file: string): string {
    const path = resolve(join(this.root, normalize(file)));
    if (relative(this.root, path).startsWith("..")) throw new SourceError(`outside site: ${file}`);
    return path;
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

  async applyAll(file: string, hash: string, changes: Change[]): Promise<EditResult> {
    const before = await this.read(file);
    if (hashSource(before) !== hash) throw new SourceError("file changed on disk, reload the page");
    const after = changes.reduce(applyChange, before);
    if (after !== before) {
      await Bun.write(this.resolve(file), after);
      this.history.push({ file, before, after });
    }
    return { file, hash: hashSource(after) };
  }

  async undo(): Promise<EditResult | null> {
    const last = this.history.pop();
    if (!last) return null;
    const current = await this.read(last.file);
    if (current !== last.after) {
      this.history.length = 0;
      throw new SourceError("file changed on disk, undo history cleared");
    }
    await Bun.write(this.resolve(last.file), last.before);
    return { file: last.file, hash: hashSource(last.before) };
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  async diff(): Promise<string> {
    const result = await Bun.$`git diff --no-color --relative -- .`.cwd(this.root).quiet().nothrow();
    return result.exitCode === 0 ? result.stdout.toString() : "";
  }
}
