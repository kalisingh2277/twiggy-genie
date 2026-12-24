import { emptyCart, viewCart } from "@/core/cart";
import { userRoute } from "@/server/http";

export const GET = userRoute(async ({ db, user }) => viewCart(db, user));

export const DELETE = userRoute(async ({ db, user }) => {
  await db.transaction((tx) => emptyCart(tx, user.id));
  return viewCart(db, user);
});
