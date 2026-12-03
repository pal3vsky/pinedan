import { useState } from "preact/hooks";
import { maxSide, sizeLabel, type Size } from "./grid.ts";

const sides = Array.from({ length: maxSide }, (_, index) => index + 1);

export function GridPicker({ current, onPick }: { current?: Size; onPick: (size: Size) => void }) {
  const [hover, setHover] = useState<Size | null>(null);
  const shown = hover ?? current ?? null;
  return (
    <div class="grid-picker" onMouseLeave={() => setHover(null)}>
      <div class="grid-picker-cells" role="grid" aria-label="Grid size">
        {sides.map((row) => (
          <div role="row" class="grid-picker-row">
            {sides.map((col) => {
              const lit = !!shown && col <= shown.cols && row <= shown.rows;
              const now = !!current && col <= current.cols && row <= current.rows;
              const size = { cols: col, rows: row };
              return (
                <button
                  role="gridcell"
                  class={`grid-picker-cell ${lit ? "lit" : ""} ${now ? "now" : ""}`}
                  aria-label={sizeLabel(size)}
                  data-size={`${col}x${row}`}
                  onMouseEnter={() => setHover(size)}
                  onFocus={() => setHover(size)}
                  onClick={() => onPick(size)}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div class="grid-picker-label">{shown ? `${sizeLabel(shown)}  ·  columns × rows` : "columns × rows"}</div>
    </div>
  );
}
