import type { Site } from "../core/site.ts";
import { SourceError, editAttribute } from "../core/source.ts";
import { applyOp, type StructureOp } from "./structure.ts";

export type LayoutOp = StructureOp | { kind: "attribute"; id: number; name: string; value: string | null };

export type LayoutRequest = { file: string; hash: string; ops: LayoutOp[] };

export function applyLayout(html: string, ops: LayoutOp[]): string {
  return ops.reduce((out, op) => (op.kind === "attribute" ? editAttribute(out, op.id, op.name, op.value) : applyOp(out, op)), html);
}

export const frameScript = `${import.meta.dir}/../ui/structure/frame.ts`;

let bundle: Promise<string> | null = null;

export function frameBundle(): Promise<string> {
  bundle ??= Bun.build({ entrypoints: [frameScript], target: "browser", minify: true, define: { "process.env.NODE_ENV": '"production"' } }).then(
    (result) => result.outputs[0]!.text(),
  );
  return bundle;
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/layout": {
      POST: async (req) => {
        const { file, hash, ops } = (await req.json()) as LayoutRequest;
        try {
          return Response.json(await site.transform(file, hash, (html) => applyLayout(html, ops)));
        } catch (error) {
          if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
          throw error;
        }
      },
    },
    "/__pinedan/frame.js": {
      GET: async () => new Response(await frameBundle(), { headers: { "content-type": "text/javascript; charset=utf-8" } }),
    },
  };
}
