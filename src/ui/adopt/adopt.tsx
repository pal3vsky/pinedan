import type { AdoptStep } from "../../core/adopt.ts";
import { applyPlan, closePlan, lineDiff, plan, summarize, toggleDropCss } from "./plan.ts";
import "./adopt.css";

function Step({ step }: { step: AdoptStep }) {
  return (
    <li class="adopt-step">
      <details>
        <summary>{step.description}</summary>
        <pre class="adopt-code">
          {lineDiff(step.before, step.after).map((line) => (
            <div class={line.kind}>{line.kind === "add" ? "+ " : line.kind === "del" ? "- " : "  "}{line.text}</div>
          ))}
        </pre>
      </details>
    </li>
  );
}

export function AdoptDialog() {
  const current = plan.value;
  if (!current) return null;
  const keydown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    closePlan();
  };
  return (
    <div class="palette-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closePlan()}>
      <div class="palette adopt" role="dialog" aria-label="Adopt this page" onKeyDown={keydown}>
        <div class="palette-heading" tabIndex={-1} ref={(element) => element?.focus()}>
          Adopt {current.file} into blocks
        </div>
        {current.steps.length ? (
          <>
            <p class="adopt-summary">{summarize(current.steps).map(({ kind, count }) => `${count} ${kind}`).join(" · ")}</p>
            <ul class="palette-list adopt-steps">
              {current.steps.map((step) => (
                <Step step={step} />
              ))}
            </ul>
          </>
        ) : (
          <p class="palette-empty">This page already uses blocks.</p>
        )}
        <footer class="adopt-actions">
          <label>
            <input type="checkbox" checked={current.dropCss} onChange={toggleDropCss} /> Also drop the page's old stylesheet
          </label>
          <button onClick={closePlan}>Cancel</button>
          <button class="primary" disabled={current.busy} onClick={() => void applyPlan()}>
            Apply
          </button>
        </footer>
      </div>
    </div>
  );
}
