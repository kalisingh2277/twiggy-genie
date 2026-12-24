export type Mealtime = "breakfast" | "lunch" | "snack time" | "dinner" | "late night";

/** Which meal it is in India right now. */
export function mealtime(now: Date): Mealtime {
  const hour = Number(now.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }));
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 16) return "lunch";
  if (hour >= 16 && hour < 19) return "snack time";
  if (hour >= 19 && hour < 23) return "dinner";
  return "late night";
}

const IDEAS: Record<Mealtime, string> = {
  breakfast: "A light breakfast, idli or upma",
  lunch: "A filling lunch that arrives quickly",
  "snack time": "An evening snack, something like chaat",
  dinner: "A proper dinner with good ratings",
  "late night": "Something small and quick, it's late",
};

export const mealIdea = (now: Date) => IDEAS[mealtime(now)];
