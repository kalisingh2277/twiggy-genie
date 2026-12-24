import { z } from "zod";
import { searchInput, searchRestaurants } from "@/core/catalogue";
import { parse, userRoute } from "@/server/http";

const num = z.coerce.number().optional();
/** Query strings are text, so numbers and booleans are converted before the shared schema checks them. */
const query = z.object({
  query: z.string().optional(), cuisine: z.string().optional(), sort: z.string().optional(),
  veg_only: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  max_price: num, min_rating: num, max_eta_minutes: num, min_spice: num, max_spice: num, limit: num,
  avoid_allergens: z.string().transform((v) => v.split(",")).optional(),
}).pipe(searchInput);

export const GET = userRoute(async ({ request, db, user }) =>
  searchRestaurants(db, user, parse(query, Object.fromEntries(new URL(request.url).searchParams))));
