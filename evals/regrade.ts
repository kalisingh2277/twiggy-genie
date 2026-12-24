/** Scores saved conversations again with the current rules, without calling a model: npm run eval:regrade <file> */
import { readFileSync } from "node:fs";
import { loadCases, loadCatalogue } from "./cases";
import { grade } from "./grade";
import type { Result } from "./report";

const { results } = JSON.parse(readFileSync(process.argv[2] ?? "evals/results/latest.json", "utf8")) as { results: Result[] };
const cases = new Map(loadCases().map((c) => [c.id, c]));
const catalogue = loadCatalogue();
let passed = 0;
for (const r of results) {
  const { success, why, violations } = grade(cases.get(r.id)!, r.turns, catalogue);
  if (success) passed++;
  else console.log(`FAIL ${r.id} ${r.request.slice(0, 50)}: ${[...why, ...violations].join("; ")}`);
}
console.log(`${passed} of ${results.length} passed`);
