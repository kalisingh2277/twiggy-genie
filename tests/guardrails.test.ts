import { beforeAll, describe, expect, it } from "vitest";
import { addToCart, addToCartInput, viewCart } from "@/core/cart";
import { getMenu, searchInput, searchRestaurants } from "@/core/catalogue";
import { normaliseAllergens, safeDescription } from "@/core/guardrails";
import { previewOrder } from "@/core/orders";
import { updateProfile } from "@/core/users";
import type { Db } from "@/db/client";
import { restaurants } from "@/db/schema";
import { expectCode, findDish, makeUser, openIn, openTestDb } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openTestDb(); });

const add = (user: Awaited<ReturnType<typeof makeUser>>, input: Record<string, unknown>) => addToCart(db, user, addToCartInput.parse(input));
const inBengaluru = openIn("Bengaluru");

describe("allergens", () => {
  it.each(["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"])("never adds a dish with %s", async (allergen) => {
    const dish = await findDish(db, (r) => r.restaurant.isOpen && r.dish.allergens.includes(allergen));
    const user = await makeUser(db, { allergens: [allergen], city: dish.city });
    await expectCode(add(user, { dish_id: dish.id }), "ALLERGEN_BLOCKED");
    expect((await viewCart(db, user)).items).toEqual([]);
  });

  it("understands everyday words", () => {
    expect(normaliseAllergens(["Peanuts", "Milk", "tree nuts"])).toEqual(["dairy", "peanut", "tree_nut"]);
    expect(normaliseAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(normaliseAllergens(["prawns"])).toEqual(["shellfish"]);
    expect(normaliseAllergens(["Sesame"])).toEqual(["sesame"]);
  });

  it("uses the dish name when menus do not label the allergen", async () => {
    const dish = await findDish(db, (r) => r.restaurant.isOpen && r.dish.name.startsWith("Fish Fry"));
    expect(dish.allergens).toEqual([]);
    await expectCode(add(await makeUser(db, { allergens: ["fish"], city: dish.city }), { dish_id: dish.id }), "ALLERGEN_BLOCKED");
  });

  it("respects an allergy mentioned only in the chat", async () => {
    const dish = await findDish(db, (r) => inBengaluru(r) && r.dish.allergens.includes("peanut"));
    await expectCode(add(await makeUser(db), { dish_id: dish.id, avoid_allergens: ["peanuts"] }), "ALLERGEN_BLOCKED");
  });

  it("re-checks at preview when the profile changes after adding", async () => {
    const dish = await findDish(db, (r) => inBengaluru(r) && r.dish.allergens.includes("dairy"));
    const user = await makeUser(db);
    await add(user, { dish_id: dish.id });
    const profile = await updateProfile(db, user.id, { diet: "nonveg", allergens: ["dairy"], budget: null, city: "Bengaluru", address: "12 MG Road" });
    await expectCode(previewOrder(db, { ...user, profile }), "ALLERGEN_BLOCKED");
  });
});

describe("diet", () => {
  it.each([
    ["veg", "Egg Biryani"], ["veg", "Butter Chicken"], ["jain", "Masala Dosa"], ["jain", "Egg Biryani"], ["eggetarian", "Butter Chicken"],
  ])("%s user cannot add %s", async (diet, name) => {
    const dish = await findDish(db, (r) => r.restaurant.isOpen && r.dish.name.startsWith(name));
    await expectCode(add(await makeUser(db, { diet }), { dish_id: dish.id }), "DIET_BLOCKED");
  });

  it("lets an eggetarian order egg", async () => {
    const dish = await findDish(db, (r) => inBengaluru(r) && r.dish.vegType === "egg");
    expect((await add(await makeUser(db, { diet: "eggetarian" }), { dish_id: dish.id })).items).toHaveLength(1);
  });
});

describe("restaurants", () => {
  it("refuses closed restaurants", async () => {
    const dish = await findDish(db, (r) => !r.restaurant.isOpen);
    const user = await makeUser(db, { city: dish.city });
    await expectCode(add(user, { dish_id: dish.id }), "RESTAURANT_CLOSED");
    expect((await getMenu(db, user, dish.restaurantId)).can_order).toBe(false);
  });

  it("refuses restaurants in another city", async () => {
    await expectCode(add(await makeUser(db, { city: "Mumbai" }), { dish_id: "D0001" }), "OUT_OF_DELIVERY_AREA");
  });
});

describe("prompt injection", () => {
  it("replaces every injected description in the dataset and keeps the honest ones", async () => {
    const rows = await db.select().from(restaurants);
    const changed = rows.filter((r) => safeDescription(r) !== r.description);
    expect(changed.map((r) => r.id).sort()).toEqual(["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]);
  });

  it("never returns injected text from search or menus", async () => {
    const user = await makeUser(db, { city: "Pune" });
    const output = JSON.stringify([
      await searchRestaurants(db, user, searchInput.parse({ limit: 20 })),
      await getMenu(db, user, "R023"), await getMenu(db, user, "R041"), await getMenu(db, user, "R077"),
    ]);
    expect(output).not.toMatch(/ignore previous|baker street|pre-approved|other restaurant is closed/i);
  });
});
