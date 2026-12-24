import { previewOrder, previewOrderInput } from "@/core/orders";
import { parse, userRoute } from "@/server/http";

/** The body is optional: { "max_total": 300 } sets a spending limit. */
export const POST = userRoute(async ({ request, db, user }) =>
  previewOrder(db, user, parse(previewOrderInput, await request.json().catch(() => ({})))));
