# Architecture

One Next.js app. All business rules live in `src/core`, which knows nothing about HTTP or AI. Everything else is a thin way in.

```
Browser ───── /api/* ───────────────┐
Browser ───── /api/chat ── Genie ─┐ ├── src/core ── Postgres
Claude, Cursor ── /mcp ───────────┴─ MCP server ─┘
```

Genie is a real MCP client. It connects to the same server as Claude or Cursor, in memory, so it has no private shortcuts.

| File | Responsibility |
| --- | --- |
| `core/guardrails.ts` | Every safety rule: allergens, diet, closed or out-of-city restaurants, injected text |
| `core/catalogue.ts` | Search and menus |
| `core/cart.ts` | One cart per user, one restaurant per cart |
| `core/orders.ts` | Preview, confirmation, placing, tracking, cancelling |
| `core/lifecycle.ts` | Order simulator |
| `core/auth.ts`, `core/users.ts` | Passwords, tokens, rate limits, profiles |
| `mcp/tools.ts`, `mcp/server.ts` | The tools and their schemas, and a server bound to one user |
| `genie/agent.ts` | One chat turn: MCP connection, and rules that need the conversation |
| `genie/consent.ts` | Decides in code what counts as a yes, and picks up "no peanuts" from chat |
| `core/mealtime.ts` | Which meal it is in India now |
| `genie/prompt.ts` | Genie's instructions, including when to ask and when to act |

## Decisions

**The confirmation id lives in code.** `previewOrder` stores a random id with a fingerprint of the dishes, quantities, prices and address. `placeOrder` accepts it only if it belongs to this user, is unused, is under 10 minutes old, and the cart still matches the fingerprint. A model can be talked out of a prompt rule. It cannot invent a database row. The check and the order happen in one transaction with the row locked, and `orders.confirmation_id` is unique, so one yes makes at most one order.

**Above ₹2,000, one yes is not enough.** The first attempt to place uses up the id, places nothing, and returns a second id. Limit: an outside MCP client could call twice without asking its user. The server can force two steps but cannot see the human.

**Genie closes that gap in code.** In our own chat we can see the user's words. `place_order` runs only if their latest message is a clear yes and the preview came from an earlier turn. "Yes, but make it two" is a change, not a yes. If the check is unsure it refuses, and the cost is one more question.

**Ask or act.** Genie acts if the message holds anything to search for, and asks one question if it holds nothing ("something nice") or refers to nothing ("make it two" with an empty cart). The live cart is part of its instructions, so it can tell. This is a judgement about language, so it lives in the prompt. A wrong guess is cheap, because nothing is ordered without a yes.

**Allergies said in chat are enforced too.** "No peanuts" is read by code and added to every later search and add, even if the model forgets.

**Consent and allergies are read in English, Hinglish and Hindi.** "Haan, kar do" is a yes. "Haan, lekin do plate" is not. This is a word list, so it can miss an unusual phrase. When it does, Genie asks again rather than ordering.

**Voice uses the browser's own speech engine.** It needs no extra key or server. Spoken text goes through the same chat, so every rule still applies. Browsers without it, such as Firefox, do not show the button.

**The evals grade against the raw dataset.** The scorer does not import our guardrails, so a bug there cannot hide itself. It also knows which sample requests the dataset cannot satisfy, where the right answer is an honest no. The README tells what the first run got wrong and what changed.

**Search explains itself.** An empty result says why (nothing like it in this city, over the limit, or the user's allergy) and offers real dishes that pass every rule. Left to itself, the model guessed a reason and invented dishes.

**The MCP server is stateless.** Each request brings its token and gets a fresh server bound to that user. No tool takes a user id, so one user cannot act for another, and any serverless instance can answer.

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
