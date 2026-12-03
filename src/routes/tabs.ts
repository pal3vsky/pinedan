import { addPage, deletePage } from "../core/pages.ts";
import type { Site } from "../core/site.ts";
import { SourceError } from "../core/source.ts";
import { addTab, readTabs, removeTab, renamePage, renameTab, reorderTabs, syncTabs, type Files, type TabsChange } from "../core/tabs.ts";

export type TabsOp = (
  | { op: "add"; label: string; href: string; template: string; at?: number }
  | { op: "rename"; href: string; label: string }
  | { op: "reorder"; hrefs: string[] }
  | { op: "remove"; href: string; deleteFile?: boolean }
  | { op: "renamePage"; from: string; to: string }
  | { op: "sync" }
  | { op: "page"; path: string; template: string; base?: string }
  | { op: "deletePage"; path: string }
) & { dryRun?: boolean };

export function applyTabsOp(files: Files, op: TabsOp): TabsChange {
  switch (op.op) {
    case "add":
      return addTab(files, op);
    case "rename":
      return renameTab(files, op.href, op.label);
    case "reorder":
      return reorderTabs(files, op.hrefs);
    case "remove":
      return removeTab(files, op.href, { deleteFile: op.deleteFile });
    case "renamePage":
      return renamePage(files, op.from, op.to);
    case "sync":
      return syncTabs(files);
    case "page":
      return addPage(files, op);
    case "deletePage":
      return deletePage(files, op.path);
    default:
      throw new SourceError(`unknown tabs op: ${(op as { op: unknown }).op}`);
  }
}

async function readPages(site: Site): Promise<Files> {
  const pages = await site.pages();
  return Object.fromEntries(await Promise.all(pages.map(async (page) => [page, await site.read(page)] as const)));
}

function failure(error: unknown): Response {
  if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
  throw error;
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/tabs": {
      GET: async () => Response.json(readTabs(await readPages(site))),
      POST: async (req) => {
        try {
          const op = (await req.json()) as TabsOp;
          const change = applyTabsOp(await readPages(site), op);
          if (op.dryRun) return Response.json({ changed: Object.keys(change.files), deleted: change.deleted, inbound: change.inbound });
          const files: Record<string, string | null> = { ...change.files, ...Object.fromEntries(change.deleted.map((path) => [path, null])) };
          for (const path of Object.keys(files)) site.resolve(path);
          await site.commit(Object.keys(change.files)[0] ?? change.deleted[0] ?? "index.html", files);
          return Response.json({ changed: Object.keys(change.files), deleted: change.deleted, inbound: change.inbound });
        } catch (error) {
          return failure(error);
        }
      },
    },
  };
}
