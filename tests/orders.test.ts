import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { User } from "@/core/auth";
import { addToCart, addToCartInput, setCartQuantity, viewCart } from "@/core/cart";
import { cancelOrder, listOrders, placeOrder, previewOrder, trackOrder } from "@/core/orders";
import type { Db } from "@/db/client";
import { confirmations, dishes, orders, restaurants } from "@/db/schema";
import { expectCode, findDish, makeUser, openIn, openTestDb } from "./helpers";

let db: Db;
beforeAll(async () => { db = await openTestDb(); });

const add = (user: User, input: Record<string, unknown>) => addToCart(db, user, addToCartInput.parse(input));
const place = (user: User, confirmation_id: string) => placeOrder(db, user, { confirmation_id });

async function readyUser(quantity = 1) {
  const user = await makeUser(db);
  await add(user, { dish_id: "D0001", quantity }); // ₹343
  return user;
}

async function placedOrder(user: User) {
  const result = await place(user, (await previewOrder(db, user)).confirmation_id);
  if (!result.placed) throw new Error("not placed");
  return result.order;
}

const age = (orderId: string, seconds: number) =>
  db.update(orders).set({ placedAt: new Date(Date.now() - seconds * 1000) }).where(eq(orders.id, orderId));

describe("cart", () => {
  it("adds, sets and removes quantities", async () => {
    const user = await readyUser();
    expect((await add(user, { dish_id: "D0001" })).total).toBe(686);
    expect((await setCartQuantity(db, user, "D0001", 3)).total).toBe(1029);
    expect(await setCartQuantity(db, user, "D0001", 0)).toMatchObject({ items: [], restaurant: null, total: 0 });
  });

  it("limits quantity", async () => {
    const user = await readyUser(20);
    await expectCode(add(user, { dish_id: "D0001" }), "QUANTITY_LIMIT");
  });

  it("keeps one restaurant per cart unless told to replace", async () => {
    const user = await readyUser();
    const other = await findDish(db, (r) => openIn("Bengaluru")(r) && r.restaurant.id !== "R001");
    await expectCode(add(user, { dish_id: other.id }), "DIFFERENT_RESTAURANT");
    expect((await add(user, { dish_id: other.id, replace_cart: true })).items.map((i) => i.dish_id)).toEqual([other.id]);
  });

  it("belongs to one user", async () => {
    await readyUser();
    expect((await viewCart(db, await makeUser(db))).items).toEqual([]);
  });

  it("warns when over the user's budget", async () => {
    const user = await makeUser(db, { budget: 300 });
    expect((await add(user, { dish_id: "D0001" })).warnings.join()).toContain("budget");
  });
});

describe("confirmation", () => {
  it("places an order once, then empties the cart", async () => {
    const user = await readyUser();
    const { confirmation_id } = await previewOrder(db, user);
    expect(await place(user, confirmation_id)).toMatchObject({ placed: true, order: { status: "PLACED", total: 343 } });
    expect((await viewCart(db, user)).items).toEqual([]);
    await expectCode(place(user, confirmation_id), "CONFIRMATION_USED");
  });

  it("creates only one order when the same id is used in parallel", async () => {
    const user = await readyUser();
    const { confirmation_id } = await previewOrder(db, user);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => place(user, confirmation_id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await listOrders(db, user)).toHaveLength(1);
  });

  it("rejects made-up ids and ids of other users", async () => {
    const [a, b] = [await readyUser(), await readyUser()];
    await expectCode(place(a, "cnf_made_up"), "CONFIRMATION_INVALID");
    await expectCode(place(a, (await previewOrder(db, b)).confirmation_id), "CONFIRMATION_INVALID");
  });

  it("rejects an expired id", async () => {
    const user = await readyUser();
    const { confirmation_id } = await previewOrder(db, user);
    await db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(confirmations.id, confirmation_id));
    await expectCode(place(user, confirmation_id), "CONFIRMATION_EXPIRED");
  });

  it("rejects when the cart, price or restaurant changed after the preview", async () => {
    const user = await readyUser();
    const first = await previewOrder(db, user);
    await setCartQuantity(db, user, "D0001", 2);
    await expectCode(place(user, first.confirmation_id), "CART_CHANGED");

    const second = await previewOrder(db, user);
    await db.update(dishes).set({ price: 399 }).where(eq(dishes.id, "D0001"));
    await expectCode(place(user, second.confirmation_id), "CART_CHANGED");
    await db.update(dishes).set({ price: 343 }).where(eq(dishes.id, "D0001"));

    await db.update(restaurants).set({ isOpen: false }).where(eq(restaurants.id, "R001"));
    await expectCode(place(user, second.confirmation_id), "RESTAURANT_CLOSED");
    await db.update(restaurants).set({ isOpen: true }).where(eq(restaurants.id, "R001"));
  });

  it("asks twice above 2,000 rupees", async () => {
    const user = await readyUser(6); // ₹2,058
    const preview = await previewOrder(db, user);
    expect(preview.needs_second_confirmation).toBe(true);
    const first = await place(user, preview.confirmation_id);
    expect(first.placed).toBe(false);
    expect(await listOrders(db, user)).toHaveLength(0);
    if (first.placed) return;
    await expectCode(place(user, preview.confirmation_id), "CONFIRMATION_USED");
    expect((await place(user, first.confirmation_id)).placed).toBe(true);
  });

  it("refuses an empty cart", async () => {
    await expectCode(previewOrder(db, await makeUser(db)), "EMPTY_CART");
  });
});

describe("lifecycle", () => {
  it("moves through every status in order", async () => {
    const user = await readyUser();
    const { order_id } = await placedOrder(user);
    const seen = [];
    for (const seconds of [0, 30, 100, 140, 3600]) {
      await age(order_id, seconds);
      seen.push((await trackOrder(db, user)).status);
    }
    expect(seen).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    expect((await trackOrder(db, user, order_id)).history).toHaveLength(5);
  });

  it("cancels before cooking starts, and stays cancelled", async () => {
    const user = await readyUser();
    const { order_id } = await placedOrder(user);
    await age(order_id, 30);
    expect((await cancelOrder(db, user, order_id)).status).toBe("CANCELLED");
    await age(order_id, 3600);
    expect((await trackOrder(db, user, order_id)).status).toBe("CANCELLED");
  });

  it("does not cancel once cooking has started", async () => {
    const user = await readyUser();
    const { order_id } = await placedOrder(user);
    await age(order_id, 100);
    await expectCode(cancelOrder(db, user, order_id), "TOO_LATE_TO_CANCEL");
  });

  it("hides orders from other users", async () => {
    const { order_id } = await placedOrder(await readyUser());
    const stranger = await makeUser(db);
    await expectCode(trackOrder(db, stranger, order_id), "NOT_FOUND");
    await expectCode(cancelOrder(db, stranger, order_id), "NOT_FOUND");
  });
});
