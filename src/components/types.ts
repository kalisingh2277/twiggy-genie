import type { z } from "zod";
import type { tools } from "@/mcp/tools";

/** What each tool returns, taken from its MCP schema so the page and the server cannot drift apart. */
type Output<K extends keyof typeof tools> = z.output<(typeof tools)[K]["output"]>;

export type SearchResult = Output<"search_restaurants">;
export type Menu = Output<"get_menu">;
export type Cart = Output<"view_cart">;
export type Preview = Output<"preview_order">;
export type Placed = Output<"place_order">;
export type Order = Output<"track_order">;
