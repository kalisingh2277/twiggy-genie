import { addToCart, addToCartInput } from "@/core/cart";
import { readBody, userRoute } from "@/server/http";

export const POST = userRoute(async ({ request, db, user }) => addToCart(db, user, await readBody(request, addToCartInput)));
