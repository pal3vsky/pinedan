import { replaceInner } from "../core/inner.ts";
import type { Site } from "../core/site.ts";
import { SourceError, hashSource, locatedElements } from "../core/source.ts";

export type InnerEdit = { file: string; hash: string; id: number; inner: string; base?: string };

export type InnerResult = { file: string; hash: string; reload: boolean };

export async function applyInner(site: Site, { file, hash, id, inner, base }: InnerEdit): Promise<InnerResult> {
  const before = await site.read(file);
  if (hashSource(before) !== hash) throw new SourceError("file changed on disk, reload the page");
  const after = replaceInner(before, id, inner, base);
  if (after !== before) await Bun.write(site.resolve(file), after);
  return { file, hash: hashSource(after), reload: locatedElements(after).length !== locatedElements(before).length };
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/inner": {
      POST: async (req) =>
        applyInner(site, (await req.json()) as InnerEdit).then(
          (result) => Response.json(result),
          (error) => {
            if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
            throw error;
          },
        ),
    },
  };
}
