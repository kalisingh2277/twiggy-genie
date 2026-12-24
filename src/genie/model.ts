import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export const DEFAULT_MODEL = "google:gemini-3.5-flash-lite";

/** GENIE_MODEL is "provider:model". Returns null when that provider has no API key. */
export function genieModel(id = process.env.GENIE_MODEL || DEFAULT_MODEL): LanguageModel | null {
  const [provider, ...rest] = id.split(":");
  const name = rest.join(":");
  if (provider === "google") {
    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    return apiKey ? createGoogleGenerativeAI({ apiKey })(name) : null;
  }
  if (provider === "groq") {
    const apiKey = process.env.GROQ_API_KEY;
    return apiKey ? createGroq({ apiKey })(name) : null;
  }
  throw new Error(`GENIE_MODEL must start with "google:" or "groq:", got "${id}"`);
}
