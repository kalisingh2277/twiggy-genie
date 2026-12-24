import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const [{ drizzle }, { Pool }] = await Promise.all([import("drizzle-orm/node-postgres"), import("pg")]);
    return drizzle(new Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 }), { schema });
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");

  // Local fallback: Postgres compiled to WASM, so the project runs with no setup.
  const { openLocalDb } = await import("./local");
  return openLocalDb(".data/pglite");
}

const cache = globalThis as unknown as { twiggyDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  cache.twiggyDb ??= connect().catch((error) => {
    cache.twiggyDb = undefined; // let the next request retry
    throw error;
  });
  return cache.twiggyDb;
}
