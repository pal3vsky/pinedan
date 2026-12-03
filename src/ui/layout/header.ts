export const minHeader = 40;
export const maxHeader = 800;

export function headerHeight(start: number, delta: number, scale: number): number {
  return Math.round(Math.min(maxHeader, Math.max(minHeader, start + delta / (scale || 1))));
}
