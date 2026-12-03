import { signal } from "@preact/signals";
import type { AdoptStep, StepKind } from "../../core/adopt.ts";
import type { AdoptPlanResponse, AdoptResponse } from "../../routes/adopt.ts";
import { registerCommand } from "../commands.ts";

export type AdoptHost = {
  file: () => string;
  applied: (result: AdoptResponse) => void;
  say: (text: string, error?: boolean) => void;
};

export type Plan = AdoptPlanResponse & { dropCss: boolean; busy: boolean };

export const plan = signal<Plan | null>(null);

let host: AdoptHost | null = null;

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/__pinedan/api/${path}`, init);
  if (response.ok) return response.json();
  const { error } = await response.json().catch(() => ({ error: response.statusText }));
  throw new Error(error);
}

export const adoptApi = {
  plan: (file: string) => send<AdoptPlanResponse>(`adopt?file=${encodeURIComponent(file)}`),
  apply: (file: string, hash: string, steps: StepKind[]) =>
    send<AdoptResponse>("adopt", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file, hash, steps }) }),
};

export function chosenSteps(current: Plan): StepKind[] {
  return current.kinds.filter((kind) => kind !== "legacy-css" || current.dropCss);
}

export type DiffLine = { kind: "add" | "del" | "same" | "gap"; text: string };

export function lineDiff(before: string, after: string): DiffLine[] {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: "same", text: a[i++]! });
      j++;
    } else if (j < b.length && (i === a.length || table[i]![j + 1]! > table[i + 1]![j]!)) lines.push({ kind: "add", text: b[j++]! });
    else lines.push({ kind: "del", text: a[i++]! });
  }
  const changed = (index: number) => lines[index] !== undefined && lines[index]!.kind !== "same";
  const shown: DiffLine[] = [];
  lines.forEach((line, index) => {
    if (line.kind !== "same" || changed(index - 1) || changed(index + 1)) shown.push(line);
    else if (shown.at(-1)?.kind !== "gap") shown.push({ kind: "gap", text: "…" });
  });
  return shown;
}

export function summarize(steps: AdoptStep[]): { kind: StepKind; count: number }[] {
  const counts = new Map<StepKind, number>();
  for (const step of steps) counts.set(step.kind, (counts.get(step.kind) ?? 0) + 1);
  return [...counts].map(([kind, count]) => ({ kind, count }));
}

export async function openPlan() {
  if (!host) return;
  try {
    plan.value = { ...(await adoptApi.plan(host.file())), dropCss: false, busy: false };
  } catch (error) {
    host.say((error as Error).message, true);
  }
}

export function closePlan() {
  plan.value = null;
}

export function toggleDropCss() {
  const current = plan.peek();
  if (current) plan.value = { ...current, dropCss: !current.dropCss };
}

export async function applyPlan() {
  const current = plan.peek();
  if (!current || !host || current.busy) return;
  plan.value = { ...current, busy: true };
  try {
    const result = await adoptApi.apply(current.file, current.hash, chosenSteps(current));
    plan.value = null;
    host.say(result.steps.length ? `Adopted ${result.steps.length} change${result.steps.length === 1 ? "" : "s"}` : "Nothing to adopt");
    host.applied(result);
  } catch (error) {
    plan.value = { ...current, busy: false };
    host.say((error as Error).message, true);
  }
}

export function registerAdopt(next: AdoptHost): () => void {
  host = next;
  return registerCommand({
    id: "page.adopt",
    title: "Adopt this page into blocks",
    section: "Page",
    keywords: ["migrate", "convert", "legacy", "blocks", "kit"],
    run: openPlan,
  });
}
