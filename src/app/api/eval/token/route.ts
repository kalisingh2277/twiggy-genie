import { rateLimit } from "@/core/auth";
import { createEvalUser, evalProfileInput } from "@/core/users";
import { clientIp, parse, publicRoute } from "@/server/http";

/** Required contract: makes a fresh user with the given profile and returns a bearer token for /mcp. */
export const POST = publicRoute(async ({ request, db }) => {
  await rateLimit(db, `eval:${clientIp(request)}`, 300, 60);
  // No cookie is involved, so any content type is fine: be lenient with test clients.
  const profile = parse(evalProfileInput, await request.json().catch(() => null));
  const { token, expiresAt } = await createEvalUser(db, profile);
  return { token, expires_at: expiresAt.toISOString() };
});
