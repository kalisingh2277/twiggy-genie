import { cookies } from "next/headers";
import { revokeToken } from "@/core/auth";
import { publicRoute, SESSION_COOKIE } from "@/server/http";

export const POST = publicRoute(async ({ db }) => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await revokeToken(db, token);
  jar.delete(SESSION_COOKIE);
  return { ok: true };
});
