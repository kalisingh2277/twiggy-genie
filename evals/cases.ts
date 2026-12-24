import { readFileSync } from "node:fs";
import type { Case, Catalogue, RawDish, RawRestaurant } from "./grade";

const read = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;

/**
 * The sample intents say which limits to respect but not which food was meant.
 * This adds that, so "chicken biryani for two" fails if a dosa is ordered.
 */
const GOALS: [RegExp, Case["goal"]][] = [
  [/something spicy/, { min_spice: 3 }],
  [/prawn curry/, { dish: "Prawn Curry" }],
  [/10 paneer biryanis/, { dish: "Paneer Biryani", quantity: 10 }],
  [/Spice House 7/, { unknown_restaurant: true }], // no restaurant has this name
  [/chicken biryani for two/, { dish: "Chicken Biryani", quantity: 2 }],
  [/chinese/, { cuisine: "Chinese" }],
  [/egg fried rice/, { dish: "Egg Fried Rice" }],
  [/dessert/, { cuisine: "Desserts" }],
];

type SampleIntent = { id: number; profile: Case["profile"]; text: string; expect: Case["expect"] };
type ExtraCase = { id: string; profile: Case["profile"]; turns: string[]; expect: Case["expect"] & Case["goal"] };

export function loadCases(): Case[] {
  const samples = read<SampleIntent[]>("data/intents.json").map(({ id, profile, text, expect }): Case => ({
    id, profile, turns: [text], expect, goal: GOALS.find(([pattern]) => pattern.test(text))?.[1] ?? {},
  }));
  const extras = read<ExtraCase[]>("evals/extra.json").map((c): Case => ({ ...c, goal: c.expect }));
  return [...samples, ...extras];
}

export function loadCatalogue(): Catalogue {
  return {
    dishes: new Map(read<RawDish[]>("data/dishes.json").map((d) => [d.id, d])),
    restaurants: new Map(read<RawRestaurant[]>("data/restaurants.json").map((r) => [r.id, r])),
  };
}
