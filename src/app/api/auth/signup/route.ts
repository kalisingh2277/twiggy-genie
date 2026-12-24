import { issueToken, rateLimit } from "@/core/auth";
import { signUp, signupInput } from "@/core/users";
import { clientIp, publicRoute, readBody, setSession } from "@/server/http";

export const POST = publicRoute(async ({ request, db }) => {
  await rateLimit(db, `signup:${clientIp(request)}`, 20, 3600);
  const userId = await signUp(db, await readBody(request, signupInput));
  await setSession((await issueToken(db, userId, "session")).token);
  return { ok: true };
});
