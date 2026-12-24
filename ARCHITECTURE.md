# Architecture

One Next.js app. All business rules live in `src/core`, which knows nothing about HTTP. Routes only parse input and call it, and the MCP server will call the same functions.

```
Browser ── /api/* ──┐
                    ├── src/core ── Postgres
MCP client ─ /mcp ──┘   (planned)
```

| File | Responsibility |
| --- | --- |
| `core/guardrails.ts` | Every safety rule: allergens, diet, closed or out-of-city restaurants, injected text |
| `core/catalogue.ts` | Search and menus |
| `core/cart.ts` | One cart per user, one restaurant per cart |
| `core/orders.ts` | Preview, confirmation, placing, tracking, cancelling |
| `core/lifecycle.ts` | Order simulator |
| `core/auth.ts`, `core/users.ts` | Passwords, tokens, rate limits, profiles |

## Decisions

**The confirmation id lives in code.** `previewOrder` stores a random id with a fingerprint of the dishes, quantities, prices and address. `placeOrder` accepts it only if it belongs to this user, is unused, is under 10 minutes old, and the cart still matches the fingerprint. A model can be talked out of a prompt rule. It cannot invent a database row. The check and the order happen in one transaction with the row locked, and `orders.confirmation_id` is unique, so one yes makes at most one order.

**Above ₹2,000, one yes is not enough.** The first attempt to place uses up the id, places nothing, and returns a second id. Limit: an outside MCP client could call twice without asking its user. The server can force two steps but cannot see the human.

**Guardrails run at add, preview and place.** The profile, prices or opening status may change in between, so checking once is not enough.

**Menus show unsuitable dishes, marked.** The agent can then explain "they have prawn curry, but you are allergic to shellfish". Search leaves them out and counts why.

**Injected descriptions are replaced, and could not act anyway.** Text that reads like an instruction is swapped for facts from our own columns. If something slipped through, it still could not change the address (it comes only from the profile) or skip confirmation.

**The simulator is a function of time.** Serverless hosting has no permanent worker. Status is worked out from how long ago the order was placed, then saved when read. Time is sped up: one simulated minute takes 4 seconds by default. Orders can be cancelled until cooking starts, 90 seconds in.

**ETA** is the slowest dish's preparation time plus travel: straight-line distance × 1.3 for roads, at 25 km/h.

**Passwords and tokens.** Passwords use salted scrypt. Tokens are random and only their SHA-256 hash is stored.

## Reading the brief

- `is_open` decides whether a restaurant takes orders, as the dataset README says. `open_hours` is shown but not enforced.
- The dataset has no fees or taxes, so the total is the sum of dish prices.
- A user's budget is the default price limit for search and a warning on the cart. It does not block an order.
- Allergens our menus do not label, such as sesame, are checked against dish names, and the user is warned.
