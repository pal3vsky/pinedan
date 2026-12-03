import { cell } from "../../kit/templates.ts";
import type { LayoutOp } from "../../routes/layout.ts";

export type Size = { cols: number; rows: number };

export type GridCell = { id: number; empty: boolean };

export type GridState = { id: number; cols: number; cells: GridCell[] };

export type GridPlan = { ops: LayoutOp[]; error?: undefined } | { error: string; ops?: undefined };

export const maxSide = 3;

export function gridSize(cols: number, count: number): Size {
  const width = Math.min(Math.max(cols, 1), maxSide);
  return { cols: width, rows: Math.max(1, Math.ceil(count / width)) };
}

export function sizeLabel({ cols, rows }: Size): string {
  return `${cols} × ${rows}`;
}

export function emptyCells(count: number): string {
  return Array.from({ length: count }, () => cell([])).join("\n");
}

export function planResize(grid: GridState, next: Size): GridPlan {
  if (next.cols < 1 || next.rows < 1 || next.cols > maxSide || next.rows > maxSide) return { error: `grids go up to ${maxSide} × ${maxSide}` };
  const count = next.cols * next.rows;
  const ops: LayoutOp[] = [];
  if (next.cols !== grid.cols) ops.push({ kind: "attribute", id: grid.id, name: "data-cols", value: String(next.cols) });
  if (count < grid.cells.length) {
    const dropped = grid.cells.slice(count);
    if (dropped.some((each) => !each.empty)) return { error: "Empty the last cells before making the grid smaller" };
    ops.push(...dropped.toReversed().map((each): LayoutOp => ({ kind: "remove", id: each.id })));
  }
  if (count > grid.cells.length) {
    const last = grid.cells.at(-1);
    const html = emptyCells(count - grid.cells.length);
    ops.push(last ? { kind: "insert", target: last.id, position: "after", html } : { kind: "insert", target: grid.id, position: "append", html });
  }
  return { ops };
}
