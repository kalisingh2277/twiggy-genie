import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { dishes, restaurants } from "@/db/schema";
import type { User } from "./auth";
import { AppError } from "./errors";
import { travelMinutes } from "./geo";
import { allergensInDish, dishBlocks, normaliseAllergens, profileWarnings, restaurantBlocks, safeDescription, type Dish, type Restaurant } from "./guardrails";

export const CUISINES = ["South Indian", "North Indian", "Chinese", "Street Food", "Healthy", "Seafood", "Biryani", "Desserts"] as const;

export const searchInput = z.object({
  query: z.string().max(100).optional().describe("Dish, cuisine or restaurant words, e.g. 'chicken biryani'. Leave out adjectives such as 'spicy' or 'cheap' and use the filters."),
  cuisine: z.enum(CUISINES).optional(),
  veg_only: z.boolean().optional().describe("Only vegetarian dishes. The user's own diet is always applied."),
  max_price: z.number().positive().optional().describe("Highest price in rupees for one dish. Defaults to the user's budget."),
  min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating."),
  max_eta_minutes: z.number().positive().optional().describe("Latest arrival: preparation plus travel time."),
  min_spice: z.number().int().min(0).max(5).optional().describe("0 = none, 5 = very hot. 'Spicy' means 3 or more."),
  max_spice: z.number().int().min(0).max(5).optional().describe("'Mild' or 'not spicy' means 2 or less."),
  avoid_allergens: z.array(z.string()).optional().describe("Extra things to avoid for this search. The user's saved allergens are always applied."),
  sort: z.enum(["rating", "price", "eta"]).default("rating").describe("Use price for 'cheapest' and eta for 'fastest'."),
  limit: z.number().int().min(1).max(20).default(8).describe("Restaurants to return."),
});

const DISHES_PER_RESTAURANT = 4;

type Hit = { dish: Dish; restaurant: Restaurant; eta: number };

const words = (text: string) =>
  text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));

/** Models put these in the query although they are filters. No dish name contains them, so they would match nothing. */
const FILTER_WORDS = new Set(words(
  "jain vegetarian nonveg gluten dairy lactose free without no any food dish dishes meal breakfast lunch dinner snack " +
  "spicy mild light cheap cheapest best good nice something order quick fast in under for with and or the a"));
const queryWords = (text: string) => words(text).filter((w) => !FILTER_WORDS.has(w));

function matches(query: string[], dish: Dish, restaurant: Restaurant) {
  const food = new Set(words(`${dish.name} ${restaurant.cuisine}`));
  const place = new Set(words(restaurant.name));
  return query.every((w) => food.has(w)) || query.every((w) => place.has(w));
}

export const dishView = (d: Dish) => ({
  id: d.id, name: d.name, price: d.price, veg_type: d.vegType, jain_friendly: d.jainFriendly,
  spice_level: d.spiceLevel, allergens: d.allergens, rating: d.rating, prep_minutes: d.prepMinutes,
});

export const restaurantView = (r: Restaurant) => ({
  id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: safeDescription(r),
  rating: r.rating, price_band: r.priceBand, is_open: r.isOpen, open_hours: r.openHours,
});

export async function searchRestaurants(db: Db, { profile }: User, input: z.output<typeof searchInput>) {
  const rows = await db.select({ dish: dishes, restaurant: restaurants })
    .from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(restaurants.city, profile.city));

  const query = queryWords(input.query ?? "");
  const avoided = [...new Set([...profile.allergens, ...normaliseAllergens(input.avoid_allergens ?? [])])];
  const maxPrice = input.max_price ?? profile.budget ?? Infinity;

  /** Counts why dishes that matched the words were left out, so an agent can explain an empty result. */
  const leftOut = { allergen: 0, diet: 0, closed: 0, over_price: 0, too_slow: 0, spice_or_rating: 0 };
  const hits: Hit[] = [];
  /** Everything this user could order right now, whether or not it matches. */
  const orderable: Hit[] = [];

  for (const { dish, restaurant } of rows) {
    const eta = dish.prepMinutes + travelMinutes(restaurant, profile);
    const hasAllergen = allergensInDish(dish, avoided).length > 0;
    if (restaurant.isOpen && !hasAllergen && !dishBlocks(dish, profile).length && dish.price <= maxPrice && !(input.veg_only && dish.vegType !== "veg")) {
      orderable.push({ dish, restaurant, eta });
    }
    if (input.cuisine && restaurant.cuisine !== input.cuisine) continue;
    if (query.length && !matches(query, dish, restaurant)) continue;

    if (hasAllergen) leftOut.allergen++;
    else if (dishBlocks(dish, profile).length || (input.veg_only && dish.vegType !== "veg")) leftOut.diet++;
    else if (!restaurant.isOpen) leftOut.closed++;
    else if (dish.price > maxPrice) leftOut.over_price++;
    else if (eta > (input.max_eta_minutes ?? Infinity)) leftOut.too_slow++;
    else if (
      dish.spiceLevel < (input.min_spice ?? 0) || dish.spiceLevel > (input.max_spice ?? 5) ||
      restaurant.rating < (input.min_rating ?? 0)
    ) leftOut.spice_or_rating++;
    else hits.push({ dish, restaurant, eta });
  }

  const order = {
    rating: (a: Hit, b: Hit) => b.restaurant.rating - a.restaurant.rating || b.dish.rating - a.dish.rating,
    price: (a: Hit, b: Hit) => a.dish.price - b.dish.price || b.dish.rating - a.dish.rating,
    eta: (a: Hit, b: Hit) => a.eta - b.eta || b.dish.rating - a.dish.rating,
  }[input.sort];
  hits.sort((a, b) => order(a, b) || a.dish.id.localeCompare(b.dish.id));

  const groups = Map.groupBy(hits, (h) => h.restaurant.id);
  return {
    restaurants: [...groups.values()].slice(0, input.limit).map((group) => ({
      ...restaurantView(group[0]!.restaurant),
      matching_dishes: group.length,
      dishes: group.slice(0, DISHES_PER_RESTAURANT).map(({ dish, eta }) => ({ ...dishView(dish), eta_minutes: eta })),
    })),
    total_restaurants: groups.size,
    total_dishes: hits.length,
    applied: {
      city: profile.city, diet: profile.diet, avoided_allergens: avoided,
      max_price: Number.isFinite(maxPrice) ? maxPrice : null,
    },
    left_out: leftOut,
    why_empty: hits.length ? null : whyEmpty(leftOut, profile.city, avoided),
    alternatives: hits.length ? [] : closest(orderable, query, input.cuisine),
    warnings: profileWarnings(profile),
  };
}

/** The reason for an empty result, in words, so a model does not have to guess one. */
function whyEmpty(leftOut: Record<string, number>, city: string, avoided: string[]) {
  const reasons = [
    [leftOut.allergen, `contain something the user avoids (${avoided.join(", ")})`],
    [leftOut.diet, "do not fit the user's diet"],
    [leftOut.closed, "are at restaurants that are closed"],
    [leftOut.over_price, "cost too much"],
    [leftOut.too_slow, "would arrive too late"],
    [leftOut.spice_or_rating, "miss the spice or rating filter"],
  ].filter(([count]) => count);
  return reasons.length
    ? `Matching dishes exist in ${city}, but ${reasons.map(([count, why]) => `${count} ${why}`).join(", ")}.`
    : `No restaurant in ${city} has a dish like this.`;
}

/** Real dishes to offer instead: most words in common first, then the best rated, each name once. */
function closest(orderable: Hit[], query: string[], cuisine?: string) {
  const score = ({ dish, restaurant }: Hit) => {
    const food = new Set(words(dish.name));
    return query.filter((w) => food.has(w)).length + (restaurant.cuisine === cuisine ? 1 : 0);
  };
  const ranked = orderable.map((hit) => ({ ...hit, score: score(hit) }))
    .sort((a, b) => b.score - a.score || b.dish.rating - a.dish.rating || a.dish.id.localeCompare(b.dish.id));
  const byName = new Map<string, Hit>();
  for (const hit of ranked) {
    const name = hit.dish.name.replace(/ \((Regular|Large|Combo|Special)\)$/, "");
    if (!byName.has(name)) byName.set(name, hit);
  }
  return [...byName.values()].slice(0, 3).map(({ dish, restaurant, eta }) => ({
    id: dish.id, name: dish.name, price: dish.price, restaurant: restaurant.name, eta_minutes: eta,
  }));
}

export async function cuisinesIn(db: Db, city: string) {
  const rows = await db.selectDistinct({ cuisine: restaurants.cuisine }).from(restaurants)
    .where(and(eq(restaurants.city, city), eq(restaurants.isOpen, true))).orderBy(asc(restaurants.cuisine));
  return rows.map((r) => r.cuisine);
}

export async function getMenu(db: Db, { profile }: User, restaurantId: string) {
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new AppError("NOT_FOUND", `There is no restaurant ${restaurantId}.`);
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(asc(dishes.id));
  const travel = travelMinutes(restaurant, profile);
  const orderProblems = restaurantBlocks(restaurant, profile).map((b) => b.message);
  return {
    restaurant: restaurantView(restaurant),
    can_order: orderProblems.length === 0,
    order_problems: orderProblems,
    dishes: menu.map((dish) => {
      const blocks = dishBlocks(dish, profile).map((b) => b.message);
      return { ...dishView(dish), eta_minutes: dish.prepMinutes + travel, allowed_for_user: blocks.length === 0, blocked_because: blocks };
    }),
    warnings: profileWarnings(profile),
  };
}
