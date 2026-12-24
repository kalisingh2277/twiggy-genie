import { trackOrder } from "@/core/orders";
import { userRoute } from "@/server/http";

export const GET = userRoute<{ id: string }>(async ({ db, user, params }) => trackOrder(db, user, params.id));
