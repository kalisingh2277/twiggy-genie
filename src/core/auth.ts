import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { profiles, rateLimits, tokens, users } from "@/db/schema";
import { AppError } from "./errors";
import type { Profile } from "./guardrails";

export type User = { id: string; name: string; email: string; profile: Profile };
type TokenKind = (typeof tokens.$inferSelect)["kind"];

export const TOKEN_DAYS: Record<TokenKind, number> = { session: 30, mcp: 90, eval: 30 };

// ---- Passwords: salted scrypt ----

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, SCRYPT, (error, key) => (error ? reject(error) : resolve(key))));

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt)).toString("base64url")}`;
}

async function passwordMatches(password: string, stored: string) {
  const [salt = "", hash = ""] = stored.split(".");
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Checked when the email is unknown, so response time does not reveal who has an account. */
const DUMMY_HASH = `${"A".repeat(22)}.${"A".repeat(43)}`;

export async function verifyLogin(db: Db, email: string, password: string) {
  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase()));
  const ok = await passwordMatches(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user?.passwordHash || !ok) throw new AppError("UNAUTHORIZED", "Wrong email or password.");
  return user.id;
}

// ---- Bearer tokens: random, stored only as a hash ----

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function issueToken(db: Db, userId: string, kind: TokenKind) {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + TOKEN_DAYS[kind] * 86_400_000);
  await db.insert(tokens).values({ userId, kind, hash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function userFromToken(db: Db, token: string | undefined): Promise<User> {
  if (token) {
    const [row] = await db
      .select({ id: users.id, name: users.name, email: users.email, profile: profiles })
      .from(tokens)
      .innerJoin(users, eq(users.id, tokens.userId))
      .innerJoin(profiles, eq(profiles.userId, tokens.userId))
      .where(and(eq(tokens.hash, hashToken(token)), gt(tokens.expiresAt, new Date())));
    if (row) return row;
  }
  throw new AppError("UNAUTHORIZED", "Missing, invalid or expired token.");
}

export const revokeToken = (db: Db, token: string) => db.delete(tokens).where(eq(tokens.hash, hashToken(token)));

// ---- Rate limiting ----

/** Allows `limit` calls per key in each window. One atomic upsert, so it holds across servers. */
export async function rateLimit(db: Db, key: string, limit: number, windowSeconds: number) {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowSeconds * 1000);
  const [row] = await db.insert(rateLimits).values({ key, count: 1, resetAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.resetAt} <= now() then 1 else ${rateLimits.count} + 1 end`,
        resetAt: sql`case when ${rateLimits.resetAt} <= now() then excluded.reset_at else ${rateLimits.resetAt} end`,
      },
    })
    .returning();
  if (row && row.count > limit) throw new AppError("RATE_LIMITED", "Too many attempts. Please wait a minute and try again.");
}
