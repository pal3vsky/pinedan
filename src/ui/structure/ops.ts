import { signal } from "@preact/signals";
import { api, fileOf, type EditResult } from "../api.ts";
import type { LayoutOp } from "../../routes/layout.ts";
import { select } from "../selection.ts";
import { elementAtPath } from "./model.ts";

export type Host = { say: (text: string, error?: boolean) => void; changed: () => void };

export type Notice = { text: string; path: number[] | null };

export const frameDocument = signal<Document | null>(null);
export const notice = signal<Notice | null>(null);

let host: Host = { say: () => {}, changed: () => {} };
let pending: number[] | null = null;
let busy = 0;
let waiters: (() => void)[] = [];
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

export function connect(next: Host) {
  host = next;
}

export function say(text: string, error = false) {
  host.say(text, error);
}

export function trackRequests(target: { fetch: typeof fetch } = globalThis) {
  const original = target.fetch;
  target.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    busy++;
    return original(input, init).finally(() => {
      busy--;
      if (busy === 0) for (const resolve of waiters.splice(0)) resolve();
    });
  }) as typeof fetch;
}

export function idle(): Promise<void> {
  return busy === 0 ? Promise.resolve() : new Promise((resolve) => waiters.push(resolve));
}

async function settle(document: Document) {
  const active = document.activeElement as HTMLElement | null;
  if (active?.isContentEditable) active.blur();
  await idle();
}

async function post(path: string, body: unknown): Promise<EditResult> {
  const response = await fetch(`/__pinedan/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error((await response.json().catch(() => ({ error: response.statusText }))).error);
  return response.json();
}

export function send(file: string, hash: string, ops: LayoutOp[]): Promise<EditResult> {
  const [op] = ops;
  if (ops.length === 1 && op!.kind === "attribute") return api.edit({ ...op!, file, hash });
  if (ops.length === 1) return post("structure", { file, hash, op });
  return post("layout", { file, hash, ops });
}

export type Run = { ops: LayoutOp[]; select?: number[] | null; message: string; undo?: number[] };

export async function run({ ops, select: path = null, message, undo }: Run): Promise<boolean> {
  const document = frameDocument.peek();
  if (!document || !ops.length) return false;
  await settle(document);
  try {
    await send(fileOf(document.location), document.documentElement.dataset.pdHash!, ops);
  } catch (error) {
    say((error as Error).message, true);
    return false;
  }
  pending = path;
  host.changed();
  if (undo) showNotice({ text: message, path: undo });
  else say(message);
  document.defaultView?.location.reload();
  return true;
}

export function showNotice(next: Notice | null) {
  notice.value = next;
  clearTimeout(noticeTimer);
  if (next) noticeTimer = setTimeout(() => (notice.value = null), 6000);
}

export function expectSelection(path: number[] | null) {
  pending = path;
}

export function restoreSelection(document: Document) {
  if (pending) select(elementAtPath(document, pending));
  pending = null;
}
