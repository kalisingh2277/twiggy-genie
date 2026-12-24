import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { expect } from "vitest";
import { userFromToken, type User } from "@/core/auth";
import { createEvalUser, evalProfileInput } from "@/core/users";
import type { Db } from "@/db/client";
import { openLocalDb } from "@/db/local";
import * as schema from "@/db/schema";
import { seedCatalogue } from "@/db/seed";

/** In-memory Postgres by default. Set TEST_DATABASE_URL to run against a real server. */
export async function openTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return openLocalDb();
  const db = drizzle(new Pool({ connectionString: url, max: 10 }), { schema });
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedCatalogue(db);
  return db;
}

export async function makeUser(db: Db, profile: Record<string, unknown> = {}): Promise<User> {
  const { token } = await createEvalUser(db, evalProfileInput.parse({ diet: "nonveg", allergens: [], city: "Bengaluru", ...profile }));
  return userFromToken(db, token);
}

type DishRow = { dish: typeof schema.dishes.$inferSelect; restaurant: typeof schema.restaurants.$inferSelect };

/** First dish in the dataset, by id, that passes the test, with its restaurant's city. */
export async function findDish(db: Db, test: (row: DishRow) => boolean) {
  const rows = await db.select({ dish: schema.dishes, restaurant: schema.restaurants })
    .from(schema.dishes).innerJoin(schema.restaurants, eq(schema.restaurants.id, schema.dishes.restaurantId)).orderBy(schema.dishes.id);
  const row = rows.find(test);
  if (!row) throw new Error("No such dish in the dataset");
  return { ...row.dish, city: row.restaurant.city };
}

export const openIn = (city: string) => ({ restaurant }: DishRow) => restaurant.city === city && restaurant.isOpen;

export const expectCode = (promise: Promise<unknown>, code: string) => expect(promise).rejects.toMatchObject({ code });
