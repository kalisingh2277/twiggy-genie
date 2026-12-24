import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { carts, profiles, users } from "@/db/schema";
import { hashPassword, issueToken } from "./auth";
import { AppError } from "./errors";
import { areaPoint, parseCity } from "./geo";
import { normaliseAllergens, type Profile } from "./guardrails";

/** Accepts "non-veg", "Vegetarian" and so on, because the brief itself writes diets several ways. */
const diet = z.string().transform((v) => v.toLowerCase().replace(/[^a-z]/g, "")).pipe(
  z.enum(["veg", "vegetarian", "jain", "eggetarian", "nonveg", "nonvegetarian"]),
).transform((v) => (v === "vegetarian" ? "veg" : v === "nonvegetarian" ? "nonveg" : v));

const city = z.string().transform((value, ctx) => {
  const found = parseCity(value);
  if (!found) ctx.addIssue({ code: "custom", message: "We deliver in Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune." });
  return found ?? z.NEVER;
});

const allergens = z.array(z.string().max(40)).max(20).transform(normaliseAllergens);
const budget = z.number().int().min(50).max(100_000).nullable();

export const profileInput = z.object({
  diet, allergens, budget, city,
  area: z.string().max(60).optional(),
  address: z.string().trim().min(5, "Enter your full address.").max(200),
});

export const signupInput = profileInput.extend({
  name: z.string().trim().min(1).max(80),
  email: z.email().max(200).transform((v) => v.toLowerCase()),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

export const evalProfileInput = z.object({
  diet: diet.default("nonveg"),
  allergens: allergens.default([]),
  budget: budget.optional(),
  city: city.default("Bengaluru"),
});

type ProfileInput = z.output<typeof profileInput>;

function toProfileRow({ area, ...input }: ProfileInput): Omit<Profile, "userId"> {
  const point = areaPoint(input.city, area);
  if (!point) throw new AppError("INVALID_INPUT", `Unknown area "${area}" in ${input.city}.`);
  return { ...input, ...point };
}

async function createUser(db: Db, account: typeof users.$inferInsert, profile: ProfileInput) {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values(account).onConflictDoNothing().returning({ id: users.id });
    if (!user) throw new AppError("EMAIL_TAKEN", "An account with this email already exists.");
    await tx.insert(profiles).values({ userId: user.id, ...toProfileRow(profile) });
    await tx.insert(carts).values({ userId: user.id });
    return user.id;
  });
}

export async function signUp(db: Db, { name, email, password, ...profile }: z.output<typeof signupInput>) {
  return createUser(db, { name, email, passwordHash: await hashPassword(password) }, profile);
}

/** A fresh, password-less user for automated tests. */
export async function createEvalUser(db: Db, input: z.output<typeof evalProfileInput>) {
  const userId = await createUser(
    db,
    { name: "Eval user", email: `eval-${randomUUID()}@twiggy.invalid` },
    { ...input, budget: input.budget ?? null, address: "City centre" },
  );
  return issueToken(db, userId, "eval");
}

export async function updateProfile(db: Db, userId: string, input: ProfileInput): Promise<Profile> {
  const [row] = await db.update(profiles).set(toProfileRow(input)).where(eq(profiles.userId, userId)).returning();
  if (!row) throw new AppError("NOT_FOUND", "Profile not found.");
  return row;
}
