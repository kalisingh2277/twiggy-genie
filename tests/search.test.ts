import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getMenu, searchInput, searchRestaurants } from "@/core/catalogue";
import { travelMinutes } from "@/core/geo";
import type { Db } from "@/db/client";
import { dishes as dishTable } from "@/db/schema";
import { makeUser, openTestDb } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openTestDb(); });

async function search(profile: Record<string, unknown>, input: Record<string, unknown> = {}) {
  const result = await searchRestaurants(db, await makeUser(db, profile), searchInput.parse({ limit: 20, ...input }));
  return { ...result, dishes: result.restaurants.flatMap((r) => r.dishes) };
}

describe("search", () => {
  it("answers the brief's example: spicy, under 300, in 30 minutes, no peanuts, vegetarian", async () => {
    const { dishes, restaurants } = await search({ diet: "veg", allergens: ["peanut"] }, { max_price: 300, max_eta_minutes: 30, min_spice: 3 });
    expect(dishes.length).toBeGreaterThan(0);
    expect(restaurants.every((r) => r.is_open && r.city === "Bengaluru")).toBe(true);
    for (const d of dishes) {
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("peanut");
    }
  });

  it("applies cuisine, rating and sorting", async () => {
    const { dishes, restaurants } = await search({ city: "Mumbai" }, { cuisine: "Biryani", min_rating: 4, sort: "price" });
    expect(restaurants.length).toBeGreaterThan(0);
    expect(restaurants.every((r) => r.cuisine === "Biryani" && r.rating >= 4)).toBe(true);
    const cheapest = restaurants.map((r) => r.dishes[0]!.price);
    expect(cheapest).toEqual([...cheapest].sort((a, b) => a - b));
    expect(dishes.length).toBeGreaterThan(0);
  });

  it("uses the saved budget unless the user gives a price", async () => {
    expect((await search({ budget: 150 })).dishes.every((d) => d.price <= 150)).toBe(true);
    expect((await search({ budget: 150 }, { max_price: 400 })).applied.max_price).toBe(400);
  });

  it("matches dish words, not restaurant names that share a word", async () => {
    const { dishes } = await search({ city: "Mumbai" }, { query: "chicken biryani" });
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.every((d) => d.name.includes("Chicken Biryani"))).toBe(true);
  });

  it("explains an empty result", async () => {
    const soy = await search({ diet: "veg", allergens: ["soy"], city: "Pune" }, { cuisine: "Chinese" });
    expect(soy.total_dishes).toBe(0);
    expect(soy.left_out.allergen).toBeGreaterThan(0);
    expect(soy.why_empty).toMatch(/contain something the user avoids \(soy\)/);
    const none = await search({ city: "Delhi" }, { query: "chicken biryani" });
    expect(none.total_dishes).toBe(0);
    expect(Object.values(none.left_out).every((n) => n === 0 || n === none.left_out.closed)).toBe(true);
    expect(none.why_empty).toBe("No restaurant in Delhi has a dish like this.");
  });

  it("offers real, safe dishes when nothing matches", async () => {
    const user = await makeUser(db, { diet: "veg", allergens: ["gluten"], city: "Pune" });
    const { alternatives } = await searchRestaurants(db, user, searchInput.parse({ query: "paneer biryani" }));
    expect(alternatives).toHaveLength(3);
    expect(alternatives[0]!.name).toContain("Paneer");
    for (const { id } of alternatives) {
      const [dish] = await db.select().from(dishTable).where(eq(dishTable.id, id));
      expect(dish).toMatchObject({ vegType: "veg" });
      expect(dish!.allergens).not.toContain("gluten");
    }
  });

  it("ignores filter words in the query", async () => {
    const { total_dishes } = await search({ diet: "jain", allergens: ["gluten"], city: "Pune" }, { query: "jain gluten free food" });
    expect(total_dishes).toBeGreaterThan(0);
  });
});

describe("menu and ETA", () => {
  it("returns all 25 dishes, marks unsuitable ones, and adds travel to prep time", async () => {
    const user = await makeUser(db, { diet: "veg" });
    const menu = await getMenu(db, user, "R001");
    expect(menu.dishes).toHaveLength(25);
    for (const d of menu.dishes) expect(d.allowed_for_user).toBe(d.veg_type === "veg");
    const travel = travelMinutes({ lat: 13.04221, lng: 77.61355 }, user.profile);
    expect(menu.dishes[0]!.eta_minutes).toBe(10 + travel);
  });

  it("estimates travel from distance", () => {
    const home = { lat: 12.9716, lng: 77.5946 };
    expect(travelMinutes(home, home)).toBe(0);
    // 0.045 degrees of latitude is 5.0 km; 6.5 km by road at 25 km/h is 15.6 minutes
    expect(travelMinutes(home, { ...home, lat: home.lat + 0.045 })).toBe(16);
  });
});
