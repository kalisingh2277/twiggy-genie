/** Reading the user's own words in code, for the two things we never leave to the model's judgement. */
import { LABELLED_ALLERGENS, normaliseAllergens } from "@/core/guardrails";

const YES = /\b(yes|yeah|yep|yup|yess+|ok|okay|sure|confirm(ed)?|go ahead|place (it|the order|my order|order)|order it|do it|proceed|haa?n?|ji|theek hai|thik hai|kar do|kardo|bilkul)\b|👍|✅|हाँ|हां|जी|ठीक/iu;
const NOT_A_PLAIN_YES = /\b(no|not|nope|don'?t|dont|wait|stop|hold|cancel|but|instead|change|swap|replace|remove|add|make|another|first|if|how|what|which|why|when|nahi+n?|mat|ruko|lekin|badal\w*)\b|\?|नहीं|मत/iu;

/** True only for a clear, unconditional yes. "Yes, but make it two" is a change, so it needs a new preview. */
export function isClearYes(text: string): boolean {
  return text.trim().split(/\s+/).length <= 12 && YES.test(text) && !NOT_A_PLAIN_YES.test(text);
}

const ALLERGEN_WORD =
  "tree nuts?|peanuts?|groundnuts?|nuts?|cashews?|almonds?|walnuts?|dairy|milk|lactose|cheese|gluten|wheat|soya?|eggs?|shellfish|prawns?|shrimps?|crabs?|fish|seafood";
const AVOID_PATTERNS = [
  new RegExp(`\\b(?:no|without|avoid|(?<!not )allergic to|allergy to|can'?t (?:have|eat)|cannot (?:have|eat))\\s+((?:any |the )?(?:${ALLERGEN_WORD})(?:(?:\\s*,\\s*|\\s+(?:and|or)\\s+|\\s*,\\s*(?:and|or)\\s+)(?:no )?(?:${ALLERGEN_WORD}))*)\\b`, "gi"),
  new RegExp(`\\b(${ALLERGEN_WORD})(?:\\s+|-)(?:free|allergy)\\b`, "gi"),
];

/** Things the user said to avoid in this chat, such as "no peanuts" or "gluten free". */
export function avoidedInChat(userTexts: string[]): string[] {
  const words = userTexts.flatMap((text) =>
    AVOID_PATTERNS.flatMap((pattern) =>
      [...text.matchAll(pattern)].flatMap((m) => m[1]!.match(new RegExp(`\\b(?:${ALLERGEN_WORD})\\b`, "gi")) ?? [])));
  return normaliseAllergens(words).filter((a) => LABELLED_ALLERGENS.includes(a) || a === "fish");
}
