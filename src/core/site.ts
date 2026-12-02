import { join, normalize, relative, resolve } from "node:path";
import { SourceError, editAttribute, editTexts, hashSource } from "./source.ts";

export type Edit =
  | { kind: "texts"; file: string; hash: string; id: number; texts: string[] }
  | { kind: "attribute"; file: string; hash: string; id: number; name: string; value: string | null };

export type EditResult = { file: string; hash: string };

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

  async pages(): Promise<string[]> {
    const pages = await Array.fromAsync(new Bun.Glob("**/*.html").scan({ cwd: this.root }));
    return pages.filter((page) => !page.split("/").some((part) => part.startsWith(".") || part === "node_modules")).sort();
  }

  async apply(edit: Edit): Promise<EditResult> {
    const before = await this.read(edit.file);
    if (hashSource(before) !== edit.hash) throw new SourceError("file changed on disk, reload the page");
    const after =
      edit.kind === "texts"
        ? editTexts(before, edit.id, edit.texts)
        : editAttribute(before, edit.id, edit.name, edit.value);
    if (after !== before) {
      await Bun.write(this.resolve(edit.file), after);
      this.history.push({ file: edit.file, before, after });
    }
    return { file: edit.file, hash: hashSource(after) };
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
