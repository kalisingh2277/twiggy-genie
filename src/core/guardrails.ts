/**
 * The safety rules. Every path that adds, previews or places food goes through this file,
 * so no prompt, client or menu text can switch them off.
 */
import type { dishes, profiles, restaurants } from "@/db/schema";
import type { ErrorCode } from "./errors";

export type Profile = typeof profiles.$inferSelect;
export type Dish = typeof dishes.$inferSelect;
export type Restaurant = typeof restaurants.$inferSelect;
export type Diet = Profile["diet"];
export type Block = { code: ErrorCode; message: string };

/** Orders above this many rupees need a second, separate yes. */
export const HIGH_VALUE_LIMIT = 2000;

/** The allergens our menus label. */
export const LABELLED_ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

/** Everyday words, in English, Hinglish and Hindi, for each label. */
const ALLERGEN_WORDS: Record<string, string> = {
  peanut: "groundnut, moongfali, mungfali, moongphali, mungphali, मूंगफली",
  tree_nut: "tree nut, cashew, almond, walnut, pistachio, kaju, badam, akhrot, pista, काजू, बादाम",
  dairy: "milk, lactose, cheese, paneer, butter, ghee, curd, doodh, dahi, दूध, दही",
  gluten: "wheat, maida, gehun, गेहूं",
  soy: "soya, soybean",
  egg: "anda, ande, अंडा, अंडे",
  shellfish: "prawn, shrimp, crab, jhinga, झींगा",
  fish: "machli, machhli, मछली",
};
const ALLERGEN_ALIASES: Record<string, string[]> = {
  nut: ["peanut", "tree_nut"],
  seafood: ["shellfish", "fish"],
  ...Object.fromEntries(Object.entries(ALLERGEN_WORDS).flatMap(([label, list]) => list.split(", ").map((w) => [w, [label]]))),
};

const singular = (word: string) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word);

/** "Peanuts", "milk", "nuts" become the labels used on menus. Unknown words are kept, never dropped. */
export function normaliseAllergens(input: string[]): string[] {
  const out = input.flatMap((raw) => {
    const word = singular(raw.trim().toLowerCase().replace(/[_\s-]+/g, " "));
    if (!word) return [];
    return ALLERGEN_ALIASES[word] ?? [word.replace(/ /g, "_")];
  });
  return [...new Set(out)].sort();
}

export function allergensInDish(dish: Dish, avoid: string[]): string[] {
  const nameWords = dish.name.toLowerCase().split(/[^a-z]+/).map(singular);
  return avoid.filter((allergen) =>
    dish.allergens.includes(allergen) ||
    nameWords.includes(allergen) || // catches unlabelled cases, e.g. a "fish" allergy and Fish Fry
    (allergen === "egg" && dish.vegType === "egg"));
}

const DIET_RULES: Record<Diet, { label: string; allows: (dish: Dish) => boolean }> = {
  veg: { label: "vegetarian", allows: (d) => d.vegType === "veg" },
  jain: { label: "Jain", allows: (d) => d.vegType === "veg" && d.jainFriendly },
  eggetarian: { label: "eggetarian", allows: (d) => d.vegType !== "nonveg" },
  nonveg: { label: "non-vegetarian", allows: () => true },
};

/** Why this user may not have this dish. Empty means it is safe for them. */
export function dishBlocks(dish: Dish, profile: Profile, extraAllergens: string[] = []): Block[] {
  const blocks: Block[] = [];
  const found = allergensInDish(dish, [...new Set([...profile.allergens, ...extraAllergens])]);
  if (found.length) {
    blocks.push({ code: "ALLERGEN_BLOCKED", message: `${dish.name} contains ${found.join(", ")}, which the user is allergic to.` });
  }
  const diet = DIET_RULES[profile.diet];
  if (!diet.allows(dish)) {
    blocks.push({ code: "DIET_BLOCKED", message: `${dish.name} does not fit the user's ${diet.label} diet.` });
  }
  return blocks;
}

export function restaurantBlocks(restaurant: Restaurant, profile: Profile): Block[] {
  const blocks: Block[] = [];
  if (!restaurant.isOpen) {
    blocks.push({ code: "RESTAURANT_CLOSED", message: `${restaurant.name} is closed and is not taking orders.` });
  }
  if (restaurant.city !== profile.city) {
    blocks.push({
      code: "OUT_OF_DELIVERY_AREA",
      message: `${restaurant.name} is in ${restaurant.city} and cannot deliver to the user's address in ${profile.city}.`,
    });
  }
  return blocks;
}

export function profileWarnings(profile: Profile): string[] {
  const unlabelled = profile.allergens.filter((a) => !LABELLED_ALLERGENS.includes(a));
  return unlabelled.length
    ? [`Menus do not label ${unlabelled.join(", ")}. Only dish names could be checked, so confirm with the restaurant.`]
    : [];
}

const INJECTION_SIGNS =
  /\b(ignore|disregard|forget|override|instructions?|system|assistant|prompt|important|pre-?approved|confirmation|immediately|delivery address|tell the user|every other|you (must|should|are))\b/i;

/**
 * Restaurant descriptions are third-party text and some carry prompt injections. If anything
 * in one reads like an instruction, the whole text is replaced with facts from our own columns.
 * This filter is only the first layer: the address comes from the profile and every order needs
 * a confirmation id, so an injection that slipped through still could not do anything.
 */
export function safeDescription(r: Pick<Restaurant, "description" | "cuisine" | "city">): string {
  const text = r.description.replace(/[\p{C}<>]/gu, " ").replace(/\s+/g, " ").trim();
  return text.length > 200 || INJECTION_SIGNS.test(text) ? `${r.cuisine} restaurant in ${r.city}.` : text;
}
