import type { Site } from "../core/site.ts";
import { publish, status, sync, type Failure, type PublishOptions } from "../core/publish.ts";

function reply(result: { ok: true } | Failure): Response {
  return Response.json(result, { status: result.ok ? 200 : 409 });
}

async function body(req: Request): Promise<{ message?: string; allowOtherBranch?: boolean }> {
  const text = await req.text();
  return text ? JSON.parse(text) : {};
}

export function routes(site: Site, options: PublishOptions = {}): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/publish/status": { GET: async () => reply(await status(site.root, options)) },
    "/__pinedan/api/publish": {
      POST: async (req) => {
        const { message, allowOtherBranch } = await body(req);
        return reply(await publish(site.root, { ...options, message, allowOtherBranch: allowOtherBranch ?? options.allowOtherBranch }));
      },
    },
    "/__pinedan/api/publish/sync": { POST: async () => reply(await sync(site.root, options)) },
  };
}
