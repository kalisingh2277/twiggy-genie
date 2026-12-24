import { convertToModelMessages, createUIMessageStreamResponse, safeValidateUIMessages, streamText, toUIMessageStream } from "ai";
import { rateLimit } from "@/core/auth";
import { AppError } from "@/core/errors";
import { prepareTurn } from "@/genie/agent";
import { genieModel } from "@/genie/model";
import { userRoute } from "@/server/http";

export const maxDuration = 120;

const MAX_MESSAGES = 40;
const MAX_BODY = 1_000_000;

export const POST = userRoute(async ({ request, db, user }) => {
  await rateLimit(db, `chat:${user.id}`, 20, 60);
  const model = genieModel();
  if (!model) throw new AppError("NOT_CONFIGURED", "Genie has no language model key yet. The rest of Twiggy still works.");

  const text = await request.text();
  if (text.length > MAX_BODY) throw new AppError("INVALID_INPUT", "This chat is too long. Please start a new one.");
  let body: { messages?: unknown };
  try { body = JSON.parse(text); } catch { throw new AppError("INVALID_INPUT", "The body is not valid JSON."); }
  const checked = await safeValidateUIMessages({ messages: body.messages });
  if (!checked.success || checked.data.at(-1)?.role !== "user" || checked.data.some((m) => m.role === "system")) {
    throw new AppError("INVALID_INPUT", "Send a list of chat messages that ends with one from the user.");
  }

  // Keep the newest messages, starting from one of the user's.
  const recent = checked.data.slice(-MAX_MESSAGES);
  const messages = await convertToModelMessages(recent.slice(recent.findIndex((m) => m.role === "user")), {
    ignoreIncompleteToolCalls: true,
  });
  const result = streamText({ model, ...(await prepareTurn(db, user, messages)), abortSignal: request.signal });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: (error) => {
        const message = error instanceof Error ? error.message : String(error);
        // Our own tool errors look like "CODE: explanation" and are safe to show. Anything else is logged only.
        if (/^[A-Z_]+: /.test(message)) return message;
        console.error(error);
        return "Genie could not finish that. Please try again.";
      },
    }),
  });
});
