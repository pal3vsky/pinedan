import { extname } from "node:path";
import type { HTMLBundle } from "bun";
import { Site, type Change, type Edit } from "./core/site.ts";
import { SourceError, annotate } from "./core/source.ts";

export type ServerOptions = {
  site: Site;
  port: number;
  shell?: HTMLBundle;
  inject?: string;
  assets?: Record<string, () => Promise<Response>>;
  routes?: RouteTable;
};

export type RouteTable = Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>>;

function failure(error: unknown): Response {
  if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
  throw error;
}

export function errorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof SourceError) return Response.json({ error: message }, { status: 409 });
  if (error instanceof SyntaxError || error instanceof TypeError) return Response.json({ error: `Bad request: ${message}` }, { status: 400 });
  return Response.json({ error: message }, { status: 500 });
}

function guarded(table: RouteTable[string]): RouteTable[string] {
  return Object.fromEntries(
    Object.entries(table).map(([method, handler]) => [
      method,
      async (req: Request) => {
        try {
          return await handler!(req);
        } catch (error) {
          return errorResponse(error);
        }
      },
    ]),
  );
}

export function startServer({ site, port, shell, inject, assets = {}, routes: extra = {} }: ServerOptions) {
  const routes: Record<string, HTMLBundle | RouteTable[string]> = {
    ...extra,
    ...Object.fromEntries(Object.entries(assets).map(([path, handler]) => [path, { GET: handler }])),
    "/__pinedan/api/pages": { GET: async () => Response.json(await site.pages()) },
    "/__pinedan/api/diff": { GET: async () => new Response(await site.diff()) },
    "/__pinedan/api/edit": {
      POST: async (req) => site.apply((await req.json()) as Edit).then((result) => Response.json(result), failure),
    },
    "/__pinedan/api/images": { GET: async () => Response.json(await site.images()) },
    "/__pinedan/api/edits": {
      POST: async (req) => {
        const { file, hash, changes } = (await req.json()) as { file: string; hash: string; changes: Change[] };
        return site.applyAll(file, hash, changes).then((result) => Response.json(result), failure);
      },
    },
    "/__pinedan/api/undo": {
      POST: () => site.undo().then((result) => Response.json(result), failure),
    },
  };
  for (const [path, table] of Object.entries(routes)) if (path.startsWith("/__pinedan/api/")) routes[path] = guarded(table as RouteTable[string]);
  if (shell) routes["/__pinedan/"] = shell;
  return Bun.serve({
    port,
    development: true,
    routes,
    async fetch(req) {
      let path = decodeURIComponent(new URL(req.url).pathname);
      if (path.endsWith("/")) path += "index.html";
      try {
        if (extname(path) !== ".html") {
          const file = Bun.file(site.resolve(path));
          return (await file.exists()) ? new Response(file) : new Response("not found", { status: 404 });
        }
        const html = annotate(await site.read(path));
        const body = !inject ? html : /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${inject}</body>`) : html + inject;
        return new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      } catch (error) {
        if (error instanceof SourceError) return new Response("not found", { status: 404 });
        throw error;
      }
    },
  });
}
