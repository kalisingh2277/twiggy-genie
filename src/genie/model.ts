import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { APICallError, wrapLanguageModel, type LanguageModel } from "ai";

export const DEFAULT_MODEL = "google:gemini-3.5-flash-lite";
/** Used while the first model is out of quota. Gemini counts its free daily requests per model. */
export const BACKUP_MODEL = "google:gemini-3.1-flash-lite";

type Model = Extract<Parameters<typeof wrapLanguageModel>[0]["model"], { specificationVersion: "v4" }>;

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

/** Runs each call on the first model, or on the backup when the first answers "too many requests". */
export function withBackup(first: Model, backup: Model): Model {
  const orBackup = async <T>(call: () => PromiseLike<T>, retry: () => PromiseLike<T>) => {
    try {
      return await call();
    } catch (error) {
      if (APICallError.isInstance(error) && error.statusCode === 429) return retry();
      throw error;
    }
  };
  return wrapLanguageModel({
    model: first,
    middleware: {
      specificationVersion: "v4",
      wrapGenerate: ({ doGenerate, params }) => orBackup(doGenerate, () => backup.doGenerate(params)),
      wrapStream: ({ doStream, params }) => orBackup(doStream, () => backup.doStream(params)),
    },
  });
}

/** The model for the live chat. */
export function chatModel(): LanguageModel | null {
  const first = genieModel();
  const backup = genieModel(process.env.GENIE_BACKUP_MODEL || BACKUP_MODEL);
  return first && backup ? withBackup(first as Model, backup as Model) : first;
}
