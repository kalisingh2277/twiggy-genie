import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";
import { TOKEN_DAYS, userFromToken, type User } from "@/core/auth";
import { AppError } from "@/core/errors";
import { getDb, type Db } from "@/db/client";

export const SESSION_COOKIE = "twiggy_session";

export function bearerToken(request: Request) {
  return /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
}

export async function setSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: TOKEN_DAYS.session * 86_400,
  });
}

/** The signed-in user for pages. Null when signed out. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return userFromToken(await getDb(), token).catch((error) => {
    if (error instanceof AppError) return null;
    throw error;
  });
}

export const clientIp = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

export async function readBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  // Requiring JSON also blocks cross-site form posts, which cannot set this header.
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new AppError("INVALID_INPUT", "Send a JSON body with Content-Type: application/json.");
  }
  return parse(schema, await request.json().catch(() => {
    throw new AppError("INVALID_INPUT", "The body is not valid JSON.");
  }));
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
  throw new AppError("INVALID_INPUT", issues.map((i) => (i.field ? `${i.field}: ${i.message}` : i.message)).join("; "), { issues });
}

type Context<P> = { params: Promise<P> };
type Handler<P, C> = (ctx: C & { request: Request; db: Db; params: P }) => Promise<unknown>;

function toResponse(error: unknown) {
  if (error instanceof AppError) {
    return Response.json({ error: { code: error.code, message: error.message, ...error.details } }, { status: error.status });
  }
  console.error(error);
  return Response.json({ error: { code: "INTERNAL", message: "Something went wrong on our side." } }, { status: 500 });
}

/** Turns a handler that returns data or throws AppError into a JSON route. */
export function publicRoute<P = object>(handler: Handler<P, object>) {
  return async (request: Request, context: Context<P>) => {
    try {
      const result = await handler({ request, db: await getDb(), params: await context.params });
      return result instanceof Response ? result : Response.json(result); // streams come back as a Response
    } catch (error) {
      return toResponse(error);
    }
  };
}

/** Same, but needs a session cookie or a bearer token. */
export function userRoute<P = object>(handler: Handler<P, { user: User }>) {
  return publicRoute<P>(async (ctx) => {
    const token = bearerToken(ctx.request) ?? (await cookies()).get(SESSION_COOKIE)?.value;
    return handler({ ...ctx, user: await userFromToken(ctx.db, token) });
  });
}
