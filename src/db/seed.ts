import { readFileSync } from "node:fs";
import { getTableColumns, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Db } from "./client";
import { dishes, restaurants } from "./schema";

const restaurantRow = z.object({
  id: z.string().regex(/^R\d{3}$/), name: z.string(), city: z.string(), cuisine: z.string(), description: z.string(),
  lat: z.number(), lng: z.number(), rating: z.number(), open_hours: z.string(), is_open: z.boolean(),
  price_band: z.number().int(),
}).transform((r) => ({
  id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng,
  rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
}));

const dishRow = z.object({
  id: z.string().regex(/^D\d{4}$/), restaurant_id: z.string(), name: z.string(), veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(), spice_level: z.number().int(), allergens: z.array(z.string()),
  price: z.number().int().positive(), prep_minutes: z.number().int().positive(), rating: z.number(),
}).transform((d) => ({
  id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
  spiceLevel: d.spice_level, allergens: d.allergens, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
}));

const load = <T>(file: string, row: z.ZodType<T>): T[] =>
  z.array(row).parse(JSON.parse(readFileSync(`data/${file}`, "utf8")));

/** On conflict, overwrite every column with the incoming row, so re-seeding is safe. */
function overwrite(table: PgTable) {
  return Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([, column]) => !column.primary)
      .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
  );
}

export async function seedCatalogue(db: Db) {
  const restaurantRows = load("restaurants.json", restaurantRow);
  const dishRows = load("dishes.json", dishRow);
  await db.transaction(async (tx) => {
    await tx.insert(restaurants).values(restaurantRows)
      .onConflictDoUpdate({ target: restaurants.id, set: overwrite(restaurants) });
    for (let i = 0; i < dishRows.length; i += 500) {
      await tx.insert(dishes).values(dishRows.slice(i, i + 500))
        .onConflictDoUpdate({ target: dishes.id, set: overwrite(dishes) });
    }
  });
  return { restaurants: restaurantRows.length, dishes: dishRows.length };
}
