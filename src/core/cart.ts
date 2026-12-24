import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { cartItems, carts, dishes, restaurants, type OrderLine } from "@/db/schema";
import type { User } from "./auth";
import { AppError } from "./errors";
import { travelMinutes } from "./geo";
import { dishBlocks, HIGH_VALUE_LIMIT, normaliseAllergens, profileWarnings, restaurantBlocks, type Block } from "./guardrails";

export const MAX_QUANTITY = 20;

export const addToCartInput = z.object({
  dish_id: z.string().describe("Dish id such as D0001, from search_restaurants or get_menu."),
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1).describe("How many to add to what is already there."),
  avoid_allergens: z.array(z.string()).optional().describe("Allergens the user mentioned in this chat that may not be in their profile."),
  replace_cart: z.boolean().default(false).describe("Empty the cart first. Needed to switch restaurant; ask the user before using it."),
});

/** Serialises every change to one user's cart, so parallel tool calls cannot corrupt it. */
export const lockCart = (tx: Db, userId: string) =>
  tx.select().from(carts).where(eq(carts.userId, userId)).for("update").then((rows) => rows[0]);

export async function emptyCart(tx: Db, userId: string) {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await tx.update(carts).set({ restaurantId: null }).where(eq(carts.userId, userId));
}

export async function addToCart(db: Db, user: User, input: z.output<typeof addToCartInput>) {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, user.id);
    const [row] = await tx.select({ dish: dishes, restaurant: restaurants })
      .from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(dishes.id, input.dish_id));
    if (!row) throw new AppError("NOT_FOUND", `There is no dish ${input.dish_id}.`);

    const [block] = [
      ...dishBlocks(row.dish, user.profile, normaliseAllergens(input.avoid_allergens ?? [])),
      ...restaurantBlocks(row.restaurant, user.profile),
    ];
    if (block) throw new AppError(block.code, `Not added. ${block.message}`);

    if (input.replace_cart) await emptyCart(tx, user.id);
    else if (cart?.restaurantId && cart.restaurantId !== row.restaurant.id) {
      throw new AppError("DIFFERENT_RESTAURANT",
        "Not added. The cart has dishes from another restaurant, and one order comes from one restaurant. Ask the user, then retry with replace_cart: true.",
        { cart_restaurant_id: cart.restaurantId });
    }

    const [saved] = await tx.insert(cartItems).values({ userId: user.id, dishId: row.dish.id, quantity: input.quantity })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.dishId],
        set: { quantity: sql`${cartItems.quantity} + excluded.quantity` },
        setWhere: sql`${cartItems.quantity} + excluded.quantity <= ${MAX_QUANTITY}`,
      }).returning();
    if (!saved) throw new AppError("QUANTITY_LIMIT", `Not added. The limit is ${MAX_QUANTITY} of one dish per order.`);
    await tx.update(carts).set({ restaurantId: row.restaurant.id }).where(eq(carts.userId, user.id));
    return viewCart(tx, user);
  });
}

/** Sets an exact quantity for a dish already in the cart. 0 removes it. */
export async function setCartQuantity(db: Db, user: User, dishId: string, quantity: number) {
  return db.transaction(async (tx) => {
    await lockCart(tx, user.id);
    const item = and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId));
    const [changed] = quantity === 0
      ? await tx.delete(cartItems).where(item).returning()
      : await tx.update(cartItems).set({ quantity }).where(item).returning();
    if (!changed) throw new AppError("NOT_FOUND", `${dishId} is not in the cart.`);
    if (quantity === 0 && (await tx.$count(cartItems, eq(cartItems.userId, user.id))) === 0) await emptyCart(tx, user.id);
    return viewCart(tx, user);
  });
}

/**
 * The cart as it stands now, re-checked against the current menu and profile.
 * `problems` must be empty before it can be ordered.
 */
export async function loadCart(db: Db, { id, profile }: User) {
  const rows = await db.select({ item: cartItems, dish: dishes, restaurant: restaurants })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(eq(cartItems.userId, id))
    .orderBy(asc(cartItems.addedAt), asc(dishes.id));

  const restaurant = rows[0]?.restaurant ?? null;
  const items: OrderLine[] = rows.map(({ item, dish }) => ({
    dish_id: dish.id, name: dish.name, quantity: item.quantity, unit_price: dish.price, line_total: dish.price * item.quantity,
  }));
  const problems: Block[] = [
    ...rows.flatMap(({ dish }) => dishBlocks(dish, profile)),
    ...(restaurant ? restaurantBlocks(restaurant, profile) : []),
  ];
  return {
    restaurant, items, problems,
    total: items.reduce((sum, line) => sum + line.line_total, 0),
    prepMinutes: Math.max(0, ...rows.map(({ dish }) => dish.prepMinutes)), // dishes cook in parallel
    travelMinutes: restaurant ? travelMinutes(restaurant, profile) : 0,
  };
}

export type LoadedCart = Awaited<ReturnType<typeof loadCart>>;

export function cartView(cart: LoadedCart, { profile }: User) {
  const warnings = cart.items.length ? profileWarnings(profile) : [];
  if (profile.budget && cart.total > profile.budget) {
    warnings.push(`The total of ₹${cart.total} is over the user's usual budget of ₹${profile.budget}. Point this out.`);
  }
  if (cart.total > HIGH_VALUE_LIMIT) {
    warnings.push(`The total is above ₹${HIGH_VALUE_LIMIT}, so the user must confirm twice.`);
  }
  return {
    restaurant: cart.restaurant && { id: cart.restaurant.id, name: cart.restaurant.name },
    items: cart.items,
    total: cart.total,
    eta_minutes: cart.items.length ? cart.prepMinutes + cart.travelMinutes : null,
    problems: cart.problems.map((p) => p.message),
    warnings,
  };
}

export const viewCart = async (db: Db, user: User) => cartView(await loadCart(db, user), user);
