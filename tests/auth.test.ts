import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { issueToken, rateLimit, revokeToken, userFromToken, verifyLogin } from "@/core/auth";
import { evalProfileInput, signUp, signupInput } from "@/core/users";
import type { Db } from "@/db/client";
import { tokens, users } from "@/db/schema";
import { expectCode, openTestDb } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openTestDb(); });

const form = (email: string) => signupInput.parse({
  name: "Asha", email, password: "correct horse", diet: "Non-Veg", allergens: ["Peanuts"], budget: 500, city: "Bangalore", address: "12 MG Road",
});
const unique = () => `asha-${crypto.randomUUID()}@example.com`;

describe("accounts", () => {
  it("signs up, logs in, and stores neither password nor token in plain text", async () => {
    const email = unique();
    const id = await signUp(db, form(email));
    expect(await verifyLogin(db, email.toUpperCase(), "correct horse")).toBe(id);
    await expectCode(verifyLogin(db, email, "wrong"), "UNAUTHORIZED");
    await expectCode(verifyLogin(db, unique(), "correct horse"), "UNAUTHORIZED");
    await expectCode(signUp(db, form(email)), "EMAIL_TAKEN");

    const { token } = await issueToken(db, id, "mcp");
    const stored = JSON.stringify([await db.select().from(users).where(eq(users.id, id)), await db.select().from(tokens).where(eq(tokens.userId, id))]);
    expect(stored).not.toContain("correct horse");
    expect(stored).not.toContain(token);
    expect((await userFromToken(db, token)).profile).toMatchObject({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  });

  it("rejects revoked, expired and missing tokens", async () => {
    const id = await signUp(db, form(unique()));
    const { token } = await issueToken(db, id, "session");
    await revokeToken(db, token);
    await expectCode(userFromToken(db, token), "UNAUTHORIZED");
    const old = await issueToken(db, id, "mcp");
    await db.update(tokens).set({ expiresAt: new Date(0) }).where(eq(tokens.userId, id));
    await expectCode(userFromToken(db, old.token), "UNAUTHORIZED");
    await expectCode(userFromToken(db, undefined), "UNAUTHORIZED");
  });

  it("accepts every diet in the test-token contract and rejects bad input", () => {
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) expect(evalProfileInput.parse({ diet }).diet).toBe(diet);
    expect(evalProfileInput.safeParse({ diet: "keto" }).success).toBe(false);
    expect(evalProfileInput.safeParse({ city: "Paris" }).success).toBe(false);
  });

  it("limits repeated attempts", async () => {
    const key = `test:${crypto.randomUUID()}`;
    for (let i = 0; i < 3; i++) await rateLimit(db, key, 3, 60);
    await expectCode(rateLimit(db, key, 3, 60), "RATE_LIMITED");
  });
});
