import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "./client";
import * as schema from "./schema";
import { seedCatalogue } from "./seed";

/** Embedded Postgres, migrated and seeded. With no directory it lives in memory (tests). */
export async function openLocalDb(dir?: string): Promise<Db> {
  if (dir) mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedCatalogue(db);
  return db;
}
