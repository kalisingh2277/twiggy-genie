import { issueToken, rateLimit } from "@/core/auth";
import { userRoute } from "@/server/http";

/** A personal token for connecting Claude, Cursor or another MCP client. Shown once. */
export const POST = userRoute(async ({ db, user }) => {
  await rateLimit(db, `token:${user.id}`, 10, 3600);
  const { token, expiresAt } = await issueToken(db, user.id, "mcp");
  return { token, expires_at: expiresAt.toISOString() };
});
