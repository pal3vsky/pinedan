import { signal } from "@preact/signals";
import type { Line, Slot } from "./model.ts";

export type Menu = { slot: Slot; kind: "flow" | "section"; x: number; y: number; view: "list" | "grid" | "embed" };

export type Picker = { grid: HTMLElement; x: number; y: number };

export const hovered = signal<HTMLElement | null>(null);
export const tick = signal(0);
export const menu = signal<Menu | null>(null);
export const picker = signal<Picker | null>(null);
export const dropLine = signal<Line | null>(null);
export const dragging = signal(false);
export const editable = signal(true);

let queued = false;

export function relayout() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    tick.value++;
  });
}
