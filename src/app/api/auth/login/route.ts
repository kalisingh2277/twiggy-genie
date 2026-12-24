import { z } from "zod";
import { issueToken, rateLimit, verifyLogin } from "@/core/auth";
import { clientIp, publicRoute, readBody, setSession } from "@/server/http";

const input = z.object({ email: z.string().max(200), password: z.string().max(200) });

export const POST = publicRoute(async ({ request, db }) => {
  const { email, password } = await readBody(request, input);
  await rateLimit(db, `login:${clientIp(request)}:${email.trim().toLowerCase()}`, 10, 60);
  const userId = await verifyLogin(db, email, password);
  await setSession((await issueToken(db, userId, "session")).token);
  return { ok: true };
});
