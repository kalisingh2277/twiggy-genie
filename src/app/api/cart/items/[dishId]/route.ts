import { z } from "zod";
import { MAX_QUANTITY, setCartQuantity } from "@/core/cart";
import { readBody, userRoute } from "@/server/http";

const input = z.object({ quantity: z.number().int().min(0).max(MAX_QUANTITY) });

export const PATCH = userRoute<{ dishId: string }>(async ({ request, db, user, params }) =>
  setCartQuantity(db, user, params.dishId, (await readBody(request, input)).quantity));
