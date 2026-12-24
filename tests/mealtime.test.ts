import { expect, it } from "vitest";
import { mealtime } from "@/core/mealtime";

it.each([
  ["2026-12-24T02:30:00Z", "breakfast"], // 8:00 AM in India
  ["2026-12-24T07:30:00Z", "lunch"],
  ["2026-12-24T12:00:00Z", "snack time"],
  ["2026-12-24T15:00:00Z", "dinner"],
  ["2026-12-24T18:30:00Z", "late night"], // midnight
])("%s is %s in India", (time, meal) => expect(mealtime(new Date(time))).toBe(meal));
