import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { confirmations, orderEvents, orders, restaurants } from "@/db/schema";
import type { User } from "./auth";
import { cartView, emptyCart, loadCart, lockCart, type LoadedCart } from "./cart";
import { AppError } from "./errors";
import { HIGH_VALUE_LIMIT } from "./guardrails";
import { CANCELLABLE, reachedSteps, timeline } from "./lifecycle";

export const CONFIRMATION_MINUTES = 10;

export const placeOrderInput = z.object({
  confirmation_id: z.string().describe("From preview_order, after the user has seen the preview and said yes."),
});

const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;

/** Changes if anything the user agreed to changes: dishes, quantities, prices or address. */
function fingerprint(cart: LoadedCart, user: User) {
  const lines = cart.items.map((i) => [i.dish_id, i.quantity, i.unit_price]).sort();
  return createHash("sha256").update(JSON.stringify([lines, user.profile.address, user.profile.city])).digest("hex");
}

function assertOrderable(cart: LoadedCart) {
  if (!cart.items.length) throw new AppError("EMPTY_CART", "The cart is empty.");
  const [problem] = cart.problems;
  if (problem) throw new AppError(problem.code, `This cart cannot be ordered. ${problem.message}`);
}

async function createConfirmation(db: Db, user: User, cart: LoadedCart, step: 1 | 2) {
  const row = {
    id: newId("cnf"), userId: user.id, fingerprint: fingerprint(cart, user), total: cart.total, step,
    expiresAt: new Date(Date.now() + CONFIRMATION_MINUTES * 60_000),
  };
  await db.insert(confirmations).values(row);
  return { confirmation_id: row.id, expires_at: row.expiresAt.toISOString() };
}

export const previewOrderInput = z.object({
  max_total: z.number().positive().optional()
    .describe("Spending limit in rupees, if the user gave one for this order ('under 300' is 300). The preview is refused if the total is higher."),
});

export async function previewOrder(db: Db, user: User, { max_total }: z.output<typeof previewOrderInput> = {}) {
  const cart = await loadCart(db, user);
  assertOrderable(cart);
  if (max_total && cart.total > max_total) {
    throw new AppError("OVER_LIMIT", `No preview made. The total of ₹${cart.total} is over the user's limit of ₹${max_total}. Offer something cheaper or ask them to raise it.`);
  }
  return {
    ...(await createConfirmation(db, user, cart, 1)),
    ...cartView(cart, user),
    delivery_address: `${user.profile.address}, ${user.profile.city}`,
    needs_second_confirmation: cart.total > HIGH_VALUE_LIMIT,
  };
}

/**
 * The only way to create an order. The confirmation must belong to this user, be unused and
 * unexpired, and still describe the cart exactly. It all happens in one transaction with the
 * rows locked, so two identical calls cannot both succeed.
 */
export async function placeOrder(db: Db, user: User, { confirmation_id }: z.output<typeof placeOrderInput>) {
  return db.transaction(async (tx) => {
    const [confirmation] = await tx.select().from(confirmations)
      .where(and(eq(confirmations.id, confirmation_id), eq(confirmations.userId, user.id))).for("update");
    if (!confirmation) throw new AppError("CONFIRMATION_INVALID", "Order not placed. Unknown confirmation id. Call preview_order and show the user the result.");
    if (confirmation.consumedAt) throw new AppError("CONFIRMATION_USED", "Order not placed. This confirmation was already used.");
    if (confirmation.expiresAt <= new Date()) throw new AppError("CONFIRMATION_EXPIRED", "Order not placed. The preview has expired. Call preview_order again.");

    await lockCart(tx, user.id);
    const cart = await loadCart(tx, user);
    assertOrderable(cart);
    if (fingerprint(cart, user) !== confirmation.fingerprint) {
      throw new AppError("CART_CHANGED", "Order not placed. The cart, prices or address changed after the preview. Call preview_order again.");
    }

    const now = new Date();
    await tx.update(confirmations).set({ consumedAt: now }).where(eq(confirmations.id, confirmation.id));

    if (cart.total > HIGH_VALUE_LIMIT && confirmation.step === 1) {
      return {
        placed: false as const,
        reason: `NOT placed yet. ₹${cart.total} is above ₹${HIGH_VALUE_LIMIT}. Ask the user again, naming the total, and only after a second yes call place_order with this new confirmation id.`,
        total: cart.total,
        ...(await createConfirmation(tx, user, cart, 2)),
      };
    }

    const [order] = await tx.insert(orders).values({
      id: newId("ord"), userId: user.id, restaurantId: cart.restaurant!.id, confirmationId: confirmation.id,
      items: cart.items, total: cart.total, address: `${user.profile.address}, ${user.profile.city}`,
      prepMinutes: cart.prepMinutes, travelMinutes: cart.travelMinutes, placedAt: now,
    }).returning();
    await tx.insert(orderEvents).values({ orderId: order!.id, status: "PLACED", at: now });
    await emptyCart(tx, user.id);
    return { placed: true as const, order: orderView(order!, cart.restaurant!.name, [{ status: "PLACED", at: now }]) };
  });
}

type Order = typeof orders.$inferSelect;
type Event = Pick<typeof orderEvents.$inferSelect, "status" | "at">;

function orderView(order: Order, restaurantName: string, events: Event[]) {
  const deliveredAt = timeline(order).at(-1)!.at;
  return {
    order_id: order.id, status: order.status, restaurant: restaurantName, items: order.items, total: order.total,
    delivery_address: order.address, eta_minutes: order.prepMinutes + order.travelMinutes,
    /** When the sped-up simulator will deliver it. */
    simulated_delivery_at: order.status === "CANCELLED" ? null : deliveredAt.toISOString(),
    can_cancel: CANCELLABLE.includes(order.status),
    history: events.map((e) => ({ status: e.status, at: e.at.toISOString() })),
  };
}

/** Reads an order with its row locked, first moving it to where the simulator says it is. */
async function advance(tx: Db, user: User, orderId: string) {
  const [row] = await tx.select({ order: orders, restaurantName: restaurants.name })
    .from(orders).innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id))).for("update", { of: orders });
  if (!row) throw new AppError("NOT_FOUND", "There is no such order for this user.");

  if (row.order.status !== "CANCELLED" && row.order.status !== "DELIVERED") {
    const steps = reachedSteps(row.order, new Date());
    const status = steps.at(-1)!.status;
    if (status !== row.order.status) {
      await tx.update(orders).set({ status }).where(eq(orders.id, orderId));
      await tx.insert(orderEvents).values(steps.map((s) => ({ orderId, ...s }))).onConflictDoNothing();
      row.order.status = status;
    }
  }
  return row;
}

const eventsOf = (tx: Db, orderId: string) =>
  tx.select().from(orderEvents).where(eq(orderEvents.orderId, orderId)).orderBy(asc(orderEvents.at));

async function latestOrderId(db: Db, user: User) {
  const [row] = await db.select({ id: orders.id }).from(orders).where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(1);
  if (!row) throw new AppError("NOT_FOUND", "The user has no orders yet.");
  return row.id;
}

/** Without an id, tracks the latest order. */
export async function trackOrder(db: Db, user: User, orderId?: string) {
  const id = orderId ?? (await latestOrderId(db, user));
  return db.transaction(async (tx) => {
    const { order, restaurantName } = await advance(tx, user, id);
    return orderView(order, restaurantName, await eventsOf(tx, id));
  });
}

export async function cancelOrder(db: Db, user: User, orderId: string) {
  return db.transaction(async (tx) => {
    const { order, restaurantName } = await advance(tx, user, orderId);
    if (!CANCELLABLE.includes(order.status)) {
      throw new AppError("TOO_LATE_TO_CANCEL", `Cannot cancel: the order is already ${order.status}.`);
    }
    await tx.update(orders).set({ status: "CANCELLED" }).where(eq(orders.id, orderId));
    await tx.insert(orderEvents).values({ orderId, status: "CANCELLED", at: new Date() });
    return orderView({ ...order, status: "CANCELLED" }, restaurantName, await eventsOf(tx, orderId));
  });
}

export async function listOrders(db: Db, user: User, limit = 20) {
  const rows = await db.select({ id: orders.id }).from(orders)
    .where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(limit);
  const result = [];
  for (const { id } of rows) result.push(await trackOrder(db, user, id));
  return result;
}

/** What this user orders most, for "the usual". */
export async function pastFavourites(db: Db, user: User, limit = 3) {
  const rows = await db.select({ items: orders.items, status: orders.status, restaurant: restaurants.name })
    .from(orders).innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(eq(orders.userId, user.id)).orderBy(desc(orders.placedAt)).limit(30);
  const counts = new Map<string, { dish_id: string; name: string; restaurant: string; times: number }>();
  for (const { items, status, restaurant } of rows) {
    if (status === "CANCELLED") continue;
    for (const { dish_id, name } of items) {
      const entry = counts.get(dish_id) ?? { dish_id, name, restaurant, times: 0 };
      entry.times++;
      counts.set(dish_id, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.times - a.times).slice(0, limit); // ties keep the newest first
}
