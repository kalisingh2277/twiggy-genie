import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { dynamicTool, isStepCount, jsonSchema, type JSONSchema7, type ModelMessage, type ToolSet } from "ai";
import type { User } from "@/core/auth";
import { viewCart } from "@/core/cart";
import { cuisinesIn } from "@/core/catalogue";
import { pastFavourites } from "@/core/orders";
import type { Db } from "@/db/client";
import { createMcpServer } from "@/mcp/server";
import type { ToolName } from "@/mcp/tools";
import { avoidedInChat, isClearYes, replyLanguage } from "./consent";
import { instructions } from "./prompt";

export const MAX_STEPS = 12;

type Input = Record<string, unknown>;
type Output = Record<string, unknown>;

/**
 * Rules that need the conversation, which the MCP server cannot see:
 * - place_order runs only if the user's latest message is a clear yes, and only for a preview
 *   made in an earlier turn, so the user has had a chance to read it.
 * - Anything the user said to avoid is added to every search and add, even if the model forgets.
 */
export function createTurnRules(userTexts: string[]) {
  const saidYes = isClearYes(userTexts.at(-1) ?? "");
  const avoid = avoidedInChat(userTexts);
  const issuedThisTurn = new Set<unknown>();

  return {
    before(name: string, input: Input): Input {
      if (name === ("place_order" satisfies ToolName)) {
        if (issuedThisTurn.has(input.confirmation_id)) {
          throw new Error("NOT_CONFIRMED: Not placed. The user has not seen this preview yet. Show it and wait for their reply.");
        }
        if (!saidYes) {
          throw new Error("NOT_CONFIRMED: Not placed. The user's last message is not a clear yes. Show the preview and ask them to reply yes.");
        }
      }
      if (avoid.length && (name === "search_restaurants" || name === "add_to_cart")) {
        const fromModel = Array.isArray(input.avoid_allergens) ? input.avoid_allergens : [];
        return { ...input, avoid_allergens: [...new Set([...fromModel, ...avoid])] };
      }
      return input;
    },
    after(output: Output) {
      if (output.confirmation_id) issuedThisTurn.add(output.confirmation_id);
    },
  };
}

const userTextsOf = (messages: ModelMessage[]) =>
  messages.filter((m) => m.role === "user").map((m) =>
    typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join(" "));

/** Genie is an ordinary MCP client. It talks to the same server as Claude or Cursor, just without the network hop. */
async function connectTools(db: Db, user: User, rules: ReturnType<typeof createTurnRules>): Promise<ToolSet> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "genie", version: "1.0.0" });
  await createMcpServer(db, user).connect(serverSide);
  await client.connect(clientSide);

  const { tools } = await client.listTools();
  // One call at a time: models sometimes send "remove" and "add" together, and the order matters.
  let queue: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };

  return Object.fromEntries(tools.map((tool) => [
    tool.name,
    dynamicTool({
      title: tool.title,
      description: tool.description,
      inputSchema: jsonSchema(tool.inputSchema as JSONSchema7),
      execute: (input) => inOrder(async () => {
        const args = rules.before(tool.name, (input ?? {}) as Input);
        const result = await client.callTool({ name: tool.name, arguments: args });
        if (result.isError) {
          const [first] = result.content as { text?: string }[];
          throw new Error(first?.text ?? "The tool failed.");
        }
        const output = result.structuredContent as Output;
        rules.after(output);
        return output;
      }),
    }),
  ]));
}

/** Everything one turn needs. The chat route streams it, and the evals run it to the end. */
export async function prepareTurn(db: Db, user: User, messages: ModelMessage[]) {
  const userTexts = userTextsOf(messages);
  const [tools, cart, favourites, cuisines] = await Promise.all([
    connectTools(db, user, createTurnRules(userTexts)),
    viewCart(db, user),
    pastFavourites(db, user),
    cuisinesIn(db, user.profile.city),
  ]);
  return {
    instructions: instructions({ user, cart, favourites, cuisines, language: replyLanguage(userTexts), now: new Date() }),
    messages,
    tools,
    stopWhen: isStepCount(MAX_STEPS),
  };
}
