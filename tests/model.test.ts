import { APICallError, generateText, streamText } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { expect, it } from "vitest";
import { withBackup } from "@/genie/model";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const finishReason = { unified: "stop" as const, raw: "stop" };
const refusing = (statusCode: number) => {
  const refuse = async () => { throw new APICallError({ message: "refused", url: "", requestBodyValues: {}, statusCode, isRetryable: false }); };
  return new MockLanguageModelV4({ doGenerate: refuse, doStream: refuse });
};
const backup = new MockLanguageModelV4({
  doGenerate: { content: [{ type: "text", text: "from the backup" }], finishReason, usage, warnings: [] },
  doStream: async () => ({
    stream: simulateReadableStream({ chunks: [
      { type: "text-start", id: "1" }, { type: "text-delta", id: "1", delta: "from the backup" }, { type: "text-end", id: "1" },
      { type: "finish", finishReason, usage },
    ] }),
  }),
});

it("uses the backup model when the first is out of quota, and only then", async () => {
  expect((await generateText({ model: withBackup(refusing(429), backup), prompt: "hi" })).text).toBe("from the backup");
  expect(await streamText({ model: withBackup(refusing(429), backup), prompt: "hi" }).text).toBe("from the backup");
  await expect(generateText({ model: withBackup(refusing(400), backup), prompt: "hi" })).rejects.toThrow("refused");
});
