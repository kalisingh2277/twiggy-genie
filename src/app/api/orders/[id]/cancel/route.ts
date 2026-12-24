import { cancelOrder } from "@/core/orders";
import { userRoute } from "@/server/http";

export const POST = userRoute<{ id: string }>(async ({ db, user, params }) => cancelOrder(db, user, params.id));
