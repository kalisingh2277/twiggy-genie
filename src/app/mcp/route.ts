import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { userFromToken } from "@/core/auth";
import { AppError } from "@/core/errors";
import { getDb } from "@/db/client";
import { createMcpServer } from "@/mcp/server";
import { bearerToken } from "@/server/http";

export const maxDuration = 60;

/** Browser clients such as MCP Inspector need CORS. This is safe because auth is a bearer token, never a cookie. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};

function rpcError(status: number, message: string, headers: Record<string, string> = {}) {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }, { status, headers: { ...CORS, ...headers } });
}

/** Stateless Streamable HTTP: each request carries its own token and gets its own server, so it scales on serverless. */
export async function POST(request: Request) {
  try {
    const db = await getDb();
    const user = await userFromToken(db, bearerToken(request));

    // The SDK rejects clients that do not list both types here. We always answer in JSON, so accept them.
    const headers = new Headers(request.headers);
    headers.set("accept", "application/json, text/event-stream");

    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await createMcpServer(db, user).connect(transport);
    // Built from its parts: on Vercel the request comes from another copy of the Request class, which `new Request(request)` cannot copy.
    const response = await transport.handleRequest(new Request(request.url, { method: "POST", headers, body: await request.text() }));
    for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
    return response;
  } catch (error) {
    if (error instanceof AppError) return rpcError(error.status, error.message, { "WWW-Authenticate": 'Bearer realm="twiggy"' });
    console.error(error);
    return rpcError(500, "Something went wrong on our side.");
  }
}

const notAllowed = () => rpcError(405, "This server is stateless. Use POST.", { Allow: "POST, OPTIONS" });
export const GET = notAllowed;
export const DELETE = notAllowed;
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
