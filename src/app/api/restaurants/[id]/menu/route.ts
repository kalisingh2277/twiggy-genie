import { getMenu } from "@/core/catalogue";
import { userRoute } from "@/server/http";

export const GET = userRoute<{ id: string }>(async ({ db, user, params }) => getMenu(db, user, params.id));
