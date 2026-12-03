import { replaceInner } from "../core/inner.ts";
import type { Site } from "../core/site.ts";
import { SourceError, locatedElements } from "../core/source.ts";

export type InnerEdit = { file: string; hash: string; id: number; inner: string; base?: string };

export type InnerResult = { file: string; hash: string; reload: boolean };

export async function applyInner(site: Site, { file, hash, id, inner, base }: InnerEdit): Promise<InnerResult> {
  let reload = false;
  const result = await site.transform(file, hash, (before) => {
    const after = replaceInner(before, id, inner, base);
    reload = locatedElements(after).length !== locatedElements(before).length;
    return after;
  });
  return { ...result, reload };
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
