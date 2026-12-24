import { listOrders, placeOrder, placeOrderInput } from "@/core/orders";
import { readBody, userRoute } from "@/server/http";

export const GET = userRoute(async ({ db, user }) => ({ orders: await listOrders(db, user) }));

export const POST = userRoute(async ({ request, db, user }) => placeOrder(db, user, await readBody(request, placeOrderInput)));
