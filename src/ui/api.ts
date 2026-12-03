export type EditResult = { file: string; hash: string };

export type EditBody =
  | { kind: "texts"; id: number; texts: string[] }
  | { kind: "attribute"; id: number; name: string; value: string | null };

export type EditRequest = EditBody & { file: string; hash: string };

export async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/__pinedan/api/${path}`, init);
  if (response.ok) return response.headers.get("content-type")?.includes("json") ? response.json() : (response.text() as T);
  const { error } = await response.json().catch(() => ({ error: response.statusText }));
  throw new Error(error);
}

export const api = {
  pages: () => send<string[]>("pages"),
  diff: () => send<string>("diff"),
  edit: (edit: EditRequest) =>
    send<EditResult>("edit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(edit) }),
  images: () => send<string[]>("images"),
  edits: (file: string, hash: string, changes: EditBody[]) =>
    send<EditResult>("edits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file, hash, changes }),
    }),
  inner: (edit: { file: string; hash: string; id: number; inner: string; base: string }) =>
    send<{ file: string; hash: string; reload: boolean }>("inner", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(edit),
    }),
  undo: () => send<EditResult | null>("undo", { method: "POST" }),
};

export function fileOf(location: Location): string {
  const path = decodeURIComponent(location.pathname).replace(/^\//, "");
  return path === "" || path.endsWith("/") ? `${path}index.html` : path;
}
