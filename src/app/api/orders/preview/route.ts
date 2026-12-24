import { previewOrder } from "@/core/orders";
import { userRoute } from "@/server/http";

export const POST = userRoute(async ({ db, user }) => previewOrder(db, user));
