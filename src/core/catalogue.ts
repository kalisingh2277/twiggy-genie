import { asc, eq } from "drizzle-orm";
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
  max_spice: z.number().int().min(0).max(5).optional(),
  avoid_allergens: z.array(z.string()).optional().describe("Extra things to avoid for this search. The user's saved allergens are always applied."),
  sort: z.enum(["rating", "price", "eta"]).default("rating"),
  limit: z.number().int().min(1).max(20).default(8).describe("Restaurants to return."),
});

const DISHES_PER_RESTAURANT = 4;

const words = (text: string) =>
  text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));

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

  const query = words(input.query ?? "");
  const extraAllergens = normaliseAllergens(input.avoid_allergens ?? []);
  const maxPrice = input.max_price ?? profile.budget ?? Infinity;

  /** Counts why dishes that matched the words were left out, so an agent can explain an empty result. */
  const leftOut = { allergen: 0, diet: 0, closed: 0, over_price: 0, too_slow: 0, spice_or_rating: 0 };
  type Hit = { dish: Dish; restaurant: Restaurant; eta: number };
  const hits: Hit[] = [];

  for (const { dish, restaurant } of rows) {
    if (input.cuisine && restaurant.cuisine !== input.cuisine) continue;
    if (query.length && !matches(query, dish, restaurant)) continue;

    const eta = dish.prepMinutes + travelMinutes(restaurant, profile);
    if (allergensInDish(dish, [...profile.allergens, ...extraAllergens]).length) leftOut.allergen++;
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
      city: profile.city, diet: profile.diet, avoided_allergens: [...new Set([...profile.allergens, ...extraAllergens])],
      max_price: Number.isFinite(maxPrice) ? maxPrice : null,
    },
    left_out: leftOut,
    warnings: profileWarnings(profile),
  };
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
