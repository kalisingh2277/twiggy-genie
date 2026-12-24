import type { DynamicToolUIPart } from "ai";
import type { Cart, Menu, Order, Placed, Preview, SearchResult } from "./types";

type Input = Record<string, unknown>;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "es"}`;

function describeSearch(input: Input) {
  const parts = [
    input.query, input.cuisine, input.veg_only && "vegetarian",
    input.min_spice && `spice ${input.min_spice}+`, input.max_spice !== undefined && `spice up to ${input.max_spice}`,
    input.max_price && `up to ₹${input.max_price}`, input.max_eta_minutes && `within ${input.max_eta_minutes} min`,
    Array.isArray(input.avoid_allergens) && input.avoid_allergens.length > 0 && `no ${input.avoid_allergens.join(", ")}`,
  ].filter(Boolean);
  return parts.join(", ") || "everything available";
}

/** One readable line for each finished call. */
function summary(name: string, input: Input, output: unknown): string {
  switch (name) {
    case "search_restaurants": return `Searched for ${describeSearch(input)}: ${plural((output as SearchResult).total_dishes, "dish")}`;
    case "get_menu": return `Read the menu of ${(output as Menu).restaurant.name}`;
    case "add_to_cart": {
      const line = (output as Cart).items.find((i) => i.dish_id === input.dish_id);
      return `Added ${line?.name ?? "a dish"}`;
    }
    case "update_cart_item": {
      const line = (output as Cart).items.find((i) => i.dish_id === input.dish_id);
      return line ? `Set ${line.name} to ${line.quantity}` : "Removed a dish";
    }
    case "view_cart": return "Checked the cart";
    case "preview_order": return `Prepared a preview: ₹${(output as Preview).total}`;
    case "place_order": return (output as Placed).placed ? "Placed the order" : "Asked for a second confirmation";
    case "track_order": return `Order status: ${(output as Order).status.replaceAll("_", " ").toLowerCase()}`;
    case "cancel_order": return "Cancelled the order";
    default: return name;
  }
}

const RUNNING: Record<string, string> = {
  search_restaurants: "Searching", get_menu: "Reading the menu", add_to_cart: "Adding to cart", update_cart_item: "Updating the cart",
  view_cart: "Checking the cart", preview_order: "Preparing the preview", place_order: "Placing the order",
  track_order: "Checking the order", cancel_order: "Cancelling",
};

export function ToolTrace({ part }: { part: DynamicToolUIPart }) {
  const input = (part.input ?? {}) as Input;
  const failed = part.state === "output-error";
  const done = part.state === "output-available";
  const text = done ? summary(part.toolName, input, part.output)
    : failed ? part.errorText.replace(/^[A-Z_]+: /, "")
    : `${RUNNING[part.toolName] ?? part.toolName}...`;
  return (
    <details className="text-sm text-muted">
      <summary className="cursor-pointer">
        <span aria-hidden className={failed ? "text-brand" : done ? "text-green-700" : ""}>{failed ? "✕" : done ? "✓" : "○"}</span> {text}
      </summary>
      <pre className="mt-1 max-h-60 overflow-auto rounded-lg bg-paper p-3 text-xs">
        {part.toolName} {JSON.stringify(input, null, 2)}{done && `\n\n${JSON.stringify(part.output, null, 2)}`}
      </pre>
    </details>
  );
}
