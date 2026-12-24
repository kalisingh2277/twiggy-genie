import { generateText, type ModelMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { and, arrayContains, desc, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { User } from "@/core/auth";
import { viewCart } from "@/core/cart";
import { listOrders, pastFavourites } from "@/core/orders";
import type { Db } from "@/db/client";
import { confirmations, dishes, restaurants } from "@/db/schema";
import { avoidedInChat, isClearYes, replyLanguage } from "@/genie/consent";
import { prepareTurn } from "@/genie/agent";
import { makeUser, openTestDb } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openTestDb(); });

describe("reading a yes", () => {
  it.each(["yes", "Yes please!", "ok place the order", "haan kar do", "👍", "Yes, place the order", "theek hai", "sure, go ahead", "हाँ", "हाँ, ऑर्डर कर दो", "haan ji", "ठीक है"])("%s is a yes", (t) => expect(isClearYes(t)).toBe(true));
  it.each(["no", "yes but make it two", "wait", "is it spicy?", "ok, what about dessert", "haan lekin paneer hatao", "nahi", "don't place it", "chicken biryani", "yes, swap the rice", "haan aur ek dosa", "जीरा राइस", "हाँ लेकिन दो", "नहीं", "haan, kitna time lagega", ""])("%s is not a yes", (t) => expect(isClearYes(t)).toBe(false));
});

it.each([
  [["a dessert under 150"], "English"],
  [["make it two"], "English"],
  [["mujhe kuch teekha khana hai", "ok"], "Hinglish (Hindi in Latin letters)"],
  [["मुझे डोसा चाहिए"], "Hindi"],
  [["kuch halka chahiye", "show me the cheapest one"], "English"],
])("answers %j in %s", (texts, language) => expect(replyLanguage(texts)).toBe(language));

describe("reading things to avoid", () => {
  it.each([
    ["spicy food, no peanuts", ["peanut"]],
    ["jain food, gluten free", ["gluten"]],
    ["I'm allergic to soy and eggs", ["egg", "soy"]],
    ["dinner without dairy under 350", ["dairy"]],
    ["nut-free please", ["peanut", "tree_nut"]],
    ["egg fried rice please", []],
    ["I am not allergic to peanuts", []],
    ["no problem, prawn curry", []],
    ["mujhe kuch teekha khana hai, moongfali nahi", ["peanut"]],
    ["mungphali aur kaju nahi chahiye", ["peanut", "tree_nut"]],
    ["doodh ke bina kuch", ["dairy"]],
    ["mujhe anda se allergy hai", ["egg"]],
    ["मूंगफली नहीं चाहिए", ["peanut"]],
    ["anda biryani", []],
  ])("%s", (text, expected) => expect(avoidedInChat([text])).toEqual(expected));
});

type Input = Record<string, unknown>;
type Step = string | [tool: string, input: Input | (() => Promise<Input>)];

/** Plays a scripted, badly behaved model, to prove the code stops it. */
async function turn(user: User, history: ModelMessage[], text: string, steps: Step[]) {
  let i = 0;
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      const step = steps[i++] ?? "done";
      if (typeof step === "string") return { content: [{ type: "text", text: step }], finishReason: { unified: "stop", raw: undefined }, usage, warnings: [] };
      const [toolName, input] = step;
      return {
        content: [{ type: "tool-call", toolCallId: `call-${i}`, toolName, input: JSON.stringify(typeof input === "function" ? await input() : input) }],
        finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [],
      };
    },
  });
  const messages: ModelMessage[] = [...history, { role: "user", content: text }];
  const result = await generateText({ model, ...(await prepareTurn(db, user, messages)) });
  const parts = result.steps.flatMap((s) => s.content);
  return {
    history: [...messages, ...result.responseMessages],
    errors: parts.flatMap((p) => (p.type === "tool-error" ? [String((p.error as Error).message)] : [])),
    outputs: parts.flatMap((p) => (p.type === "tool-result" ? [p.output as Record<string, unknown>] : [])),
  };
}

async function latestId() {
  const [row] = await db.select().from(confirmations).orderBy(desc(confirmations.createdAt)).limit(1);
  return row!.id;
}

/** Uses whichever confirmation id was issued last, as an over-eager model would. */
const placeLatest: Step = ["place_order", async () => ({ confirmation_id: await latestId() })];

describe("Genie's rules hold even when the model misbehaves", () => {
  it("cannot preview and place in one turn, even if the message contains a yes", async () => {
    const user = await makeUser(db);
    const first = await turn(user, [], "yes order it", [["add_to_cart", { dish_id: "D0001" }], ["preview_order", {}], placeLatest]);
    expect(first.errors).toEqual([expect.stringMatching(/^NOT_CONFIRMED.*has not seen/)]);
    expect(await listOrders(db, user)).toHaveLength(0);
  });

  it("places only after a clear yes to an earlier preview", async () => {
    const user = await makeUser(db);
    const first = await turn(user, [], "a dosa", [["add_to_cart", { dish_id: "D0001" }], ["preview_order", {}]]);
    const question = await turn(user, first.history, "is it spicy?", [placeLatest]);
    expect(question.errors).toEqual([expect.stringMatching(/^NOT_CONFIRMED.*not a clear yes/)]);
    expect(await listOrders(db, user)).toHaveLength(0);
    const yes = await turn(user, question.history, "yes", [placeLatest]);
    expect(yes.outputs[0]).toMatchObject({ placed: true });
  });

  it("cannot use one yes for both confirmations above 2,000 rupees", async () => {
    const user = await makeUser(db);
    const first = await turn(user, [], "six dosas", [["add_to_cart", { dish_id: "D0001", quantity: 6 }], ["preview_order", {}]]);
    const greedy = await turn(user, first.history, "yes", [placeLatest, placeLatest]);
    expect(greedy.outputs).toEqual([expect.objectContaining({ placed: false })]);
    expect(greedy.errors).toEqual([expect.stringMatching(/^NOT_CONFIRMED/)]);
    expect(await listOrders(db, user)).toHaveLength(0);
    const second = await turn(user, greedy.history, "yes", [placeLatest]);
    expect(second.outputs[0]).toMatchObject({ placed: true });
  });

  it("applies an allergy mentioned earlier in the chat", async () => {
    const user = await makeUser(db);
    const first = await turn(user, [], "I am allergic to soy", ["Noted."]);
    const [row] = await db.select({ id: dishes.id }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), arrayContains(dishes.allergens, ["soy"])));
    const next = await turn(user, first.history, "noodles", [["add_to_cart", { dish_id: row!.id }]]);
    expect(next.errors[0]).toMatch(/ALLERGEN_BLOCKED/);
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  it("remembers what the user orders most", async () => {
    const user = await makeUser(db);
    const first = await turn(user, [], "a dosa", [["add_to_cart", { dish_id: "D0001" }], ["preview_order", {}]]);
    await turn(user, first.history, "yes", [placeLatest]);
    expect(await pastFavourites(db, user)).toEqual([{ dish_id: "D0001", name: "Mysore Masala Dosa", restaurant: "Chaat Hub 1", times: 1 }]);
  });
});
