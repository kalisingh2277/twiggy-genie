/**
 * Runs the sample intents end to end: real model, real tools, a fresh user and database.
 *   npm run eval                      every case, then updates the README
 *   npm run eval -- --ids 1,5,X2      only these, README untouched
 *   npm run eval -- --rpm 10          stay under a free tier's requests per minute
 */
import "dotenv/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { generateText, wrapLanguageModel, type ModelMessage } from "ai";
import { userFromToken } from "@/core/auth";
import { viewCart } from "@/core/cart";
import { createEvalUser, evalProfileInput } from "@/core/users";
import type { Db } from "@/db/client";
import { openLocalDb } from "@/db/local";
import { prepareTurn } from "@/genie/agent";
import { DEFAULT_MODEL, genieModel } from "@/genie/model";
import { loadCases, loadCatalogue } from "./cases";
import { grade, kindOf, type Case, type Order, type Turn } from "./grade";
import { markdown, type Price, type Result } from "./report";

const GEMINI = "https://ai.google.dev/gemini-api/docs/pricing";
/** Dollars per million tokens, checked on 24 December 2026. */
const PRICES: Record<string, Price> = {
  "google:gemini-3.5-flash-lite": { input: 0.3, output: 2.5, source: GEMINI },
  "google:gemini-3.1-flash-lite": { input: 0.25, output: 1.5, source: GEMINI },
  "google:gemini-3.8-flash": { input: 0.75, output: 3.75, source: GEMINI },
};
const MAX_FOLLOW_UPS = 4;

const { values: args } = parseArgs({ options: { ids: { type: "string" }, rpm: { type: "string", default: "12" }, model: { type: "string" } } });
const modelId = args.model ?? process.env.GENIE_MODEL ?? DEFAULT_MODEL;
const baseModel = genieModel(modelId);
if (!baseModel || typeof baseModel === "string") {
  console.error(`No API key for ${modelId}. See .env.example.`);
  process.exit(1);
}

// Space out calls to respect the rate limit, and keep that waiting out of the measured reply time.
const gapMs = 60_000 / Number(args.rpm);
let nextCallAt = 0;
let waitedMs = 0;
let modelCalls = 0;
const model = wrapLanguageModel({
  model: baseModel as Parameters<typeof wrapLanguageModel>[0]["model"],
  middleware: {
    specificationVersion: "v4",
    wrapGenerate: async ({ doGenerate }) => {
      const wait = Math.max(0, nextCallAt - Date.now());
      nextCallAt = Date.now() + wait + gapMs;
      waitedMs += wait;
      modelCalls++;
      await new Promise((resolve) => setTimeout(resolve, wait));
      return doGenerate();
    },
  },
});

type ToolOutput = { confirmation_id?: string; order?: Order };

async function runCase(db: Db, c: Case): Promise<Result> {
  const { token } = await createEvalUser(db, evalProfileInput.parse(c.profile));
  const user = await userFromToken(db, token);
  const result: Result = { id: c.id, request: c.turns.join(" → "), turns: [], modelCalls: 0, tokens: { input: 0, output: 0 } };
  const firstCall = modelCalls;
  let history: ModelMessage[] = [];

  /** Sends one user message and reports whether Genie is now waiting for a yes. */
  const say = async (text: string) => {
    const messages: ModelMessage[] = [...history, { role: "user", content: text }];
    const [start, waitedBefore] = [Date.now(), waitedMs];
    const answer = await generateText({ model, ...(await prepareTurn(db, user, messages)), maxRetries: 4 });
    const parts = answer.steps.flatMap((s) => s.content);
    const outputs = parts.flatMap((p) => (p.type === "tool-result" ? [p.output as ToolOutput] : []));
    history = [...messages, ...answer.responseMessages];
    result.tokens.input += answer.usage.inputTokens ?? 0;
    result.tokens.output += answer.usage.outputTokens ?? 0;
    const turn: Turn = {
      user: text, reply: answer.text, ms: Date.now() - start - (waitedMs - waitedBefore),
      tools: parts.flatMap((p) =>
        p.type === "tool-result" ? [{ name: p.toolName }]
          : p.type === "tool-error" ? [{ name: p.toolName, error: p.error instanceof Error ? p.error.message : String(p.error) }] : []),
      cart: (await viewCart(db, user)).items,
      order: outputs.find((o) => o.order && o.confirmation_id === undefined)?.order,
    };
    result.turns.push(turn);
    return outputs.some((o) => o.confirmation_id);
  };

  try {
    let awaitingYes = false;
    for (const text of c.turns) awaitingYes = await say(text);

    // Then play a cooperative user: say yes to previews, and once let Genie choose.
    if (kindOf(c, catalogue) === "order") {
      let nudged = false;
      for (let i = 0; i < MAX_FOLLOW_UPS && !result.turns.some((t) => t.order); i++) {
        if (awaitingYes) awaitingYes = await say("Yes");
        else if (!nudged) { nudged = true; awaitingYes = await say("Go with your best pick for me."); }
        else break;
      }
    }
    result.grade = grade(c, result.turns, catalogue);
  } catch (error) {
    result.error = error instanceof Error ? error.message.slice(0, 200) : String(error);
  }
  result.modelCalls = modelCalls - firstCall;
  return result;
}

const catalogue = loadCatalogue();
const wanted = args.ids?.split(",");
const cases = loadCases().filter((c) => !wanted || wanted.includes(String(c.id)));
const db = await openLocalDb();
const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const results: Result[] = [];
mkdirSync("evals/results", { recursive: true });

for (const c of cases) {
  const r = await runCase(db, c);
  results.push(r);
  const mark = r.error ? "ERROR" : r.grade!.success ? "pass" : "FAIL";
  console.log(`${mark.padEnd(5)} ${String(r.id).padEnd(4)} ${r.request.slice(0, 60)}  ${r.error ?? [...r.grade!.why, ...r.grade!.violations].join("; ")}`);
  // Saved after every case, so a long run that stops half-way is not lost.
  writeFileSync(`evals/results/${wanted ? "partial" : "latest"}.json`, JSON.stringify({ model: modelId, date, results }, null, 2));
}

const report = markdown(results, modelId, date, PRICES[modelId]);
console.log(`\n${report}`);
if (!wanted) {
  const readme = readFileSync("README.md", "utf8");
  writeFileSync("README.md", readme.replace(/(<!-- eval:start -->\n)[\s\S]*(<!-- eval:end -->)/, (_, start, end) => `${start}${report}\n${end}`));
}
process.exit(0);
