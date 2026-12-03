import { adoptPage, adoptPlan, defaultSteps, stepKinds, type AdoptStep, type StepKind } from "../core/adopt.ts";
import type { Site } from "../core/site.ts";
import { SourceError, hashSource } from "../core/source.ts";

export type AdoptRequest = { file: string; hash: string; steps?: StepKind[] };

export type AdoptPlanResponse = { file: string; hash: string; steps: AdoptStep[]; kinds: readonly StepKind[] };

export type AdoptResponse = { file: string; hash: string; steps: AdoptStep[] };

function conflict(error: unknown): Response {
  if (error instanceof SourceError) return Response.json({ error: error.message }, { status: 409 });
  throw error;
}

function chosen(steps: unknown): readonly StepKind[] {
  if (steps === undefined) return defaultSteps;
  if (!Array.isArray(steps) || steps.some((step) => !stepKinds.includes(step))) throw new SourceError("unknown adopt step");
  return steps;
}

export function routes(site: Site): Record<string, Partial<Record<"GET" | "POST", (req: Request) => Promise<Response>>>> {
  return {
    "/__pinedan/api/adopt": {
      GET: async (req) => {
        const url = new URL(req.url);
        const file = url.searchParams.get("file") ?? "";
        const extra = url.searchParams.getAll("step");
        try {
          const html = await site.read(file);
          const steps = adoptPlan(html, { file, steps: chosen(extra.length ? extra : undefined) });
          return Response.json({ file, hash: hashSource(html), steps, kinds: stepKinds } satisfies AdoptPlanResponse);
        } catch (error) {
          return conflict(error);
        }
      },
      POST: async (req) => {
        try {
          const { file, hash, steps } = (await req.json()) as AdoptRequest;
          let applied: AdoptStep[] = [];
          const options = { file, steps: chosen(steps) };
          const result = await site.transform(file, hash, (html) => {
            const adoption = adoptPage(html, options);
            applied = adoption.steps;
            return adoption.html;
          });
          return Response.json({ ...result, steps: applied } satisfies AdoptResponse);
        } catch (error) {
          return conflict(error);
        }
      },
    },
  };
}
