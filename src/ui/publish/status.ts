import type { Failure, Published, Status } from "../../core/publish.ts";

export type { Failure, Published, Status };

export type StepState = "waiting" | "working" | "done" | "failed";

export const steps = ["Connect to GitHub", "Check the site", "Save your changes", "Send to GitHub"];

const stepIndex: Record<string, number> = { check: 1, commit: 2, push: 3 };

export function unpublishedCount(status: Status | Failure | null): number {
  return status?.ok ? status.files.length + status.ahead : 0;
}

export function badgeText(status: Status | Failure | null): string {
  if (!status) return "";
  if (!status.ok) return "!";
  const count = unpublishedCount(status);
  return count > 99 ? "99+" : count ? String(count) : "";
}

export function buttonLabel(status: Status | Failure | null): string {
  if (!status) return "Publish";
  if (!status.ok) return "Publish (needs attention)";
  const count = unpublishedCount(status);
  return count ? `Publish (${count} unpublished change${count === 1 ? "" : "s"})` : "Publish (everything is live)";
}

export function changeLines(status: Status): string[] {
  const waiting = status.ahead ? [`${status.ahead} saved change${status.ahead === 1 ? "" : "s"} waiting to be sent`] : [];
  return [...status.summary, ...waiting];
}

export function failedStep(step: string): number {
  return stepIndex[step] ?? 0;
}

export function stepStates(phase: "idle" | "connecting" | "publishing" | "done" | "failed", failedAt = 0): StepState[] {
  return steps.map((_, index) => {
    if (phase === "idle") return "waiting";
    if (phase === "done") return "done";
    if (phase === "connecting") return index === 0 ? "working" : "waiting";
    if (phase === "publishing") return index === 0 ? "done" : index === 1 ? "working" : "waiting";
    return index < failedAt ? "done" : index === failedAt ? "failed" : "waiting";
  });
}
