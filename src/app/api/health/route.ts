import { restaurants } from "@/db/schema";
import { publicRoute } from "@/server/http";

export const GET = publicRoute(async ({ db }) => ({ ok: true, restaurants: await db.$count(restaurants) }));
