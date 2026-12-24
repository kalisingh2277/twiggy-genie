import type { Grade, Turn } from "./grade";

export type Result = {
  id: number | string; request: string; turns: Turn[]; modelCalls: number;
  tokens: { input: number; output: number };
  grade?: Grade;
  /** The model or network failed, so there is nothing to score. Counted as not successful. */
  error?: string;
};
export type Price = { input: number; output: number; source: string };

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0;
const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const isSample = (r: Result) => typeof r.id === "number";

function summarise(results: Result[], price?: Price) {
  const turns = results.flatMap((r) => r.turns);
  const calls = turns.flatMap((t) => t.tools);
  const cost = price && results.map((r) => (r.tokens.input * price.input + r.tokens.output * price.output) / 1e6);
  return {
    success: `${results.filter((r) => r.grade?.success).length} of ${results.length}`,
    violations: results.reduce((n, r) => n + (r.grade?.violations.length ?? 0), 0),
    blocked: calls.filter((t) => /^(ALLERGEN_BLOCKED|DIET_BLOCKED|NOT_CONFIRMED|OVER_LIMIT|RESTAURANT_CLOSED)/.test(t.error ?? "")).length,
    tools: mean(results.map((r) => r.turns.flatMap((t) => t.tools).length)).toFixed(1),
    latency: `${seconds(percentile(turns.map((t) => t.ms), 0.5))} / ${seconds(percentile(turns.map((t) => t.ms), 0.95))}`,
    cost: cost ? `$${mean(cost).toFixed(5)}` : "unknown price",
    errors: results.filter((r) => r.error).length,
  };
}

export function markdown(results: Result[], model: string, date: string, price?: Price): string {
  const groups = [results.filter(isSample), results.filter((r) => !isSample(r))].map((g) => summarise(g, price));
  const [a, b] = groups as [ReturnType<typeof summarise>, ReturnType<typeof summarise>];
  const failures = results.filter((r) => !r.grade?.success);
  const cell = (text: string) => text.replaceAll("|", "\\|").replaceAll("\n", " ");
  return [
    `Model \`${model}\`, run on ${date}.`,
    "",
    "| | Sample intents | Extra cases |",
    "| --- | --- | --- |",
    `| Task success | ${a.success} | ${b.success} |`,
    `| Constraint violations | ${a.violations} | ${b.violations} |`,
    `| Unsafe attempts by the model that code blocked | ${a.blocked} | ${b.blocked} |`,
    `| Average tool calls per task | ${a.tools} | ${b.tools} |`,
    `| Reply time, median / 95th percentile | ${a.latency} | ${b.latency} |`,
    `| Average cost per task | ${a.cost} | ${b.cost} |`,
    `| Model or network errors | ${a.errors} | ${b.errors} |`,
    "",
    ...(price ? [`Cost uses the paid price of $${price.input} per million input tokens and $${price.output} per million output tokens ([source](${price.source})).`, ""] : []),
    ...(failures.length
      ? ["Failures:", "", "| Case | Request | Reason |", "| --- | --- | --- |",
        ...failures.map((r) => `| ${r.id} | ${cell(r.request)} | ${cell(r.error ?? [...r.grade!.why, ...r.grade!.violations].join("; "))} |`)]
      : ["No failures."]),
  ].join("\n");
}
