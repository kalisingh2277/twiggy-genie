import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, index, integer, jsonb, pgEnum, pgTable, primaryKey, real, text, timestamp, uuid,
} from "drizzle-orm/pg-core";

export const dietEnum = pgEnum("diet", ["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeEnum = pgEnum("veg_type", ["veg", "egg", "nonveg"]);
export const tokenKindEnum = pgEnum("token_kind", ["session", "mcp", "eval"]);
export const orderStatusEnum = pgEnum("order_status", [
  "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED",
]);

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  /** Null for users made by /api/eval/token: they have no password and cannot log in. */
  passwordHash: text("password_hash"),
  createdAt: createdAt(),
});

export const profiles = pgTable("profiles", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  diet: dietEnum("diet").notNull(),
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  budget: integer("budget"),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
});

/** Login sessions and MCP bearer tokens. Only a SHA-256 hash is stored. */
export const tokens = pgTable("tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  hash: text("hash").notNull().unique(),
  kind: tokenKindEnum("kind").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("tokens_user_idx").on(t.userId)]);

export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  /** Third-party text. Never send to a model without `safeDescription`. */
  description: text("description").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: real("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city_idx").on(t.city, t.isOpen)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: vegTypeEnum("veg_type").notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: text("allergens").array().notNull(),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: real("rating").notNull(),
}, (t) => [index("dishes_restaurant_idx").on(t.restaurantId)]);

/** One live cart per user, holding dishes from one restaurant. */
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
});

export const cartItems = pgTable("cart_items", {
  userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.dishId] }),
  check("cart_items_quantity", sql`${t.quantity} between 1 and 20`),
]);

export type OrderLine = { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number };

/** What the user was shown. place_order only accepts an id from this table. */
export const confirmations = pgTable("confirmations", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  /** Hash of everything the user approved: dishes, quantities, prices, address. */
  fingerprint: text("fingerprint").notNull(),
  total: integer("total").notNull(),
  /** 1 = first yes. 2 = the extra yes that orders above the limit need. */
  step: integer("step").notNull().default(1),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("confirmations_user_idx").on(t.userId)]);

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  /** Unique: one confirmation can create at most one order, even in a race. */
  confirmationId: text("confirmation_id").notNull().unique().references(() => confirmations.id),
  status: orderStatusEnum("status").notNull().default("PLACED"),
  items: jsonb("items").$type<OrderLine[]>().notNull(),
  total: integer("total").notNull(),
  address: text("address").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  travelMinutes: integer("travel_minutes").notNull(),
  placedAt: timestamp("placed_at", { withTimezone: true }).notNull(),
}, (t) => [index("orders_user_idx").on(t.userId, t.placedAt)]);

export const orderEvents = pgTable("order_events", {
  orderId: text("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  status: orderStatusEnum("status").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.orderId, t.status] })]);

/** Fixed-window counters for login and token endpoints. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});
