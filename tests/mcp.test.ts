import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createEvalUser, evalProfileInput } from "@/core/users";
import type { Db } from "@/db/client";
import { openTestDb } from "./helpers";

let db: Db;
vi.mock("server-only", () => ({}));
vi.mock("@/db/client", () => ({ getDb: async () => db }));
const { POST, GET } = await import("@/app/mcp/route");
beforeAll(async () => { db = await openTestDb(); });

/** On Vercel, routes get a Request from another copy of the class, which `new Request(request)` cannot copy. */
const foreign = (r: Request) =>
  ({ url: r.url, method: r.method, headers: r.headers, text: () => r.text(), [Symbol.toStringTag]: "Request" }) as unknown as Request;

/** The official SDK client, speaking real HTTP messages to our route. */
async function connect(profile: Record<string, unknown> = {}, bearer?: string) {
  const token = bearer ?? (await createEvalUser(db, evalProfileInput.parse({ city: "Bengaluru", ...profile }))).token;
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://twiggy.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) => {
      const request = new Request(url, init);
      return request.method === "GET" ? GET() : POST(foreign(request));
    },
  }));
  await client.listTools(); // makes the client check every result against its output schema
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { error: result.isError ? (result.content as { text: string }[])[0]!.text : undefined, data: result.structuredContent as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { client, call };
}

describe("MCP server", () => {
  it("publishes the required tools with input and output schemas", async () => {
    const { tools } = await (await connect()).client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining([
      "search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order",
    ]));
    expect(tools.every((t) => t.inputSchema && t.outputSchema && t.description)).toBe(true);
    expect(tools.find((t) => t.name === "place_order")!.inputSchema.required).toEqual(["confirmation_id"]);
  });

  it("completes an order from search to cancel", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"] });
    const found = await call("search_restaurants", { max_price: 300, min_spice: 3, max_eta_minutes: 30 });
    const dish = found.data.restaurants[0].dishes[0];
    expect((await call("get_menu", { restaurant_id: found.data.restaurants[0].id })).data.dishes).toHaveLength(25);
    await call("add_to_cart", { dish_id: dish.id });
    expect((await call("update_cart_item", { dish_id: dish.id, quantity: 2 })).data.total).toBe(dish.price * 2);
    expect((await call("view_cart")).data.items).toHaveLength(1);
    const preview = await call("preview_order");
    const placed = await call("place_order", { confirmation_id: preview.data.confirmation_id });
    expect(placed.data.placed).toBe(true);
    expect((await call("track_order")).data.status).toBe("PLACED");
    expect((await call("cancel_order", { order_id: placed.data.order.order_id })).data.status).toBe("CANCELLED");
  });

  it("returns refusals as tool errors the model can read", async () => {
    const { call } = await connect({ diet: "veg" });
    expect((await call("add_to_cart", { dish_id: "D0002" })).error).toMatch(/^DIET_BLOCKED/);
    expect((await call("place_order", { confirmation_id: "made-up" })).error).toMatch(/^CONFIRMATION_INVALID/);
    expect((await call("place_order")).error).toBeTruthy();
  });

  it("refuses a preview above the user's limit", async () => {
    const { call } = await connect();
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("preview_order", { max_total: 300 })).error).toMatch(/^OVER_LIMIT/);
    expect((await call("preview_order", { max_total: 343 })).data.total).toBe(343);
  });

  it("asks twice above 2,000 rupees", async () => {
    const { call } = await connect();
    await call("add_to_cart", { dish_id: "D0001", quantity: 6 });
    const first = await call("place_order", { confirmation_id: (await call("preview_order")).data.confirmation_id });
    expect(first.data.placed).toBe(false);
    expect((await call("place_order", { confirmation_id: first.data.confirmation_id })).data.placed).toBe(true);
  });

  it("rejects missing and wrong tokens with 401", async () => {
    await expect(connect({}, "wrong")).rejects.toThrow();
    const response = await POST(new Request("http://twiggy.test/mcp", { method: "POST", body: "{}" }));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
  });
});
