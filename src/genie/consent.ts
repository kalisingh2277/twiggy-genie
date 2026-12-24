/**
 * Reading the user's own words in code, for the two things we never leave to the model's judgement:
 * did they say yes, and what must be avoided. Covers English, Hinglish and Hindi.
 */
import { normaliseAllergens } from "@/core/guardrails";

/** \b only understands Latin letters, so mark word edges by hand for Hindi too. */
const word = (alternatives: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{M}])(?:${alternatives})(?![\\p{L}\\p{M}])`, flags);

const YES = word(
  "yes+|yeah|yep|yup|ok|okay|sure|confirm(?:ed)?|go ahead|place (?:it|the order|my order|order)|order it|do it|proceed|" +
  "haa?n?|ji|theek hai|thee?k h|thik hai|kar do|kardo|kar dijiye|bilkul|" +
  "हाँ|हां|जी|ठीक है|कर दो|कर दीजिए|बिल्कुल");
const NOT_A_PLAIN_YES = word(
  "no|not|nope|don'?t|wait|stop|hold|cancel|but|instead|change|swap|replace|remove|add|make|another|first|if|how|what|which|why|when|" +
  "nahi+n?|na|mat|ruko|lekin|par|badal\\w*|hata\\w*|aur|pehle|kya|kitna|kab|" +
  "नहीं|मत|रुको|लेकिन|पर|बदल\\S*|हटा\\S*|और|पहले|क्या|कितना|कब");

/** True only for a clear, unconditional yes. "Yes, but make it two" is a change, so it needs a new preview. */
export function isClearYes(text: string): boolean {
  const saysYes = YES.test(text) || /👍|✅/u.test(text);
  return text.trim().split(/\s+/).length <= 12 && saysYes && !text.includes("?") && !NOT_A_PLAIN_YES.test(text);
}

const ALLERGEN =
  "(?:tree nuts?|peanuts?|groundnuts?|nuts?|cashews?|almonds?|walnuts?|dairy|milk|lactose|cheese|gluten|wheat|soya?|eggs?|shellfish|prawns?|shrimps?|crabs?|fish|seafood|" +
  "m(?:oo|u)ng(?:f|ph)ali|kaju|badam|akhrot|doodh|dahi|gehun|anda|ande|jhinga|machh?li|" +
  "मूंगफली|काजू|बादाम|दूध|दही|गेहूं|अंडा|अंडे|झींगा|मछली)";
const LIST = `${ALLERGEN}(?:(?:\\s*,\\s*|\\s+)(?:(?:and|or|aur|ya|no|और|या)\\s+)*${ALLERGEN})*`;
const AVOID_PATTERNS = [
  // "no peanuts or soy", "allergic to eggs"
  word(`(?:no|without|avoid|(?<!not )allergic to|allergy to|can'?t (?:have|eat)|cannot (?:have|eat))\\s+(?:any |the )?(${LIST})`, "giu"),
  // "gluten free", "nut allergy"
  word(`(${ALLERGEN})(?:\\s+|-)(?:free|allergy)`, "giu"),
  // "moongfali nahi", "doodh ke bina", "anda mat dalna", "mujhe kaju se allergy hai"
  word(`(${LIST})\\s+(?:nahi+n?|mat|na ho|ke bina|bina|se (?:mujhe )?allergy|नहीं|मत|के बिना|से (?:मुझे )?एलर्जी)`, "giu"),
];

/** Things the user said to avoid in this chat, such as "no peanuts" or "moongfali nahi". */
export function avoidedInChat(userTexts: string[]): string[] {
  const found = userTexts.flatMap((text) =>
    AVOID_PATTERNS.flatMap((pattern) => [...text.matchAll(pattern)].flatMap((m) => m[1]!.match(word(ALLERGEN, "giu")) ?? [])));
  return normaliseAllergens(found);
}

const HINGLISH = word(
  "mujhe|kuch|chahiye|khana|hai|hain|nahi+n?|teekha|halka|jaldi|karo|kardo|kar do|mera|meri|aur|ke|ka|ki|mein|wala|wali|do plate|bhai|haa?n|accha|theek");

/** The language to answer in. Short replies like "ok" say nothing, so look further back. */
export function replyLanguage(userTexts: string[]): "English" | "Hinglish (Hindi in Latin letters)" | "Hindi" {
  for (const text of userTexts.toReversed()) {
    if (/\p{Script=Devanagari}/u.test(text)) return "Hindi";
    if (HINGLISH.test(text)) return "Hinglish (Hindi in Latin letters)";
    if (text.trim().split(/\s+/).length >= 3) return "English";
  }
  return "English";
}
