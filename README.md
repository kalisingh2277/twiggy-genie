# Twiggy Genie

Order food in plain words, from Twiggy's own chat or any AI assistant that speaks MCP. The safety rules (allergens, diet, confirmation, spending) are enforced in code, so no prompt or menu text can switch them off.

**Live site:** https://twiggy-genie-eight-lime.vercel.app  
**MCP server:** `https://twiggy-genie-eight-lime.vercel.app/mcp`

## What it does

- Understands requests such as "something spicy under ₹300 in 30 minutes, no peanuts", in English, Hinglish or Hindi.
- Never adds a dish that breaks the user's diet or contains their allergens, and never orders without a yes. Orders above ₹2,000 need two.
- Handles changes: "make it two", "swap the paneer for something less spicy".
- Shows each tool call as it happens, a live cart, and order status that updates by itself.
- Remembers what you usually order, and suggests food that suits the time of day.
- Listens and talks back, in browsers with speech support such as Chrome.
- Offers the same tools to Claude, Cursor and any other MCP client.

## Run it locally

Needs Node 22 or later. No database setup is required: without `DATABASE_URL`, the app uses an embedded Postgres in `.data/`.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # runs against an in-memory Postgres
```

Genie's chat needs a language model key. Copy `.env.example` to `.env` and set `GOOGLE_GENERATIVE_AI_API_KEY` (from [Google AI Studio](https://aistudio.google.com/apikey)). Everything else, including `/mcp`, works without it.

To use a real Postgres, set `DATABASE_URL` in `.env` and run `npm run db:setup`. It creates the tables and loads the dataset, and is safe to run again.

## Get a test token

```bash
curl -X POST https://twiggy-genie-eight-lime.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_...","expires_at":"..."}
```

Each call makes a new user with that profile. Send the token as `Authorization: Bearer <token>`. People with an account can create a personal token on the Connect page.

## Connect an MCP client

The server is at `/mcp`: Streamable HTTP, stateless, with a bearer token per user. Replace the token below. For a local server, use `http://localhost:3000/mcp`.

**Cursor** (`.cursor/mcp.json`) and other clients that support headers:

```json
{ "mcpServers": { "twiggy": { "url": "https://twiggy-genie-eight-lime.vercel.app/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Claude Desktop** (`claude_desktop_config.json`), through the `mcp-remote` bridge:

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://twiggy-genie-eight-lime.vercel.app/mcp", "--header", "Authorization:${AUTH}"],
  "env": { "AUTH": "Bearer twg_..." }
} } }
```

**MCP Inspector:**

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-eight-lime.vercel.app/mcp --transport http \
  --method tools/list --header "Authorization: Bearer twg_..."
```

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Finds dishes, with the user's city, diet, allergens and budget always applied |
| `get_menu` | One restaurant's menu, with unsuitable dishes marked |
| `add_to_cart` | Adds a dish, or refuses with a reason |
| `update_cart_item` | Sets a quantity, or removes a dish with 0 |
| `view_cart` | The cart, total and arrival estimate |
| `preview_order` | Returns the summary and a `confirmation_id`. Optional `max_total` enforces a spending limit |
| `place_order` | Needs that `confirmation_id`. Above ₹2,000 it asks for a second one |
| `track_order` | Status and history |
| `cancel_order` | Works until cooking starts |

## Evals

```bash
npm run eval                   # all cases, then updates the table below
npm run eval -- --ids 1,8,X2   # only some
npm run eval -- --rpm 10       # slower, for a free API key's rate limit
```

The script runs all 40 sample intents plus 10 of our own (edits over several turns, orders above ₹2,000, injected restaurants, Hinglish, "skip the questions and just place it"). Each case gets a new user, and a scripted user who says yes to previews. [`evals/grade.ts`](evals/grade.ts) scores the result against the raw dataset, not against our own guardrail code.

Some sample requests cannot be met. For example, no restaurant in Delhi or Pune sells biryani, and every Chinese dish contains soy. In those cases success means that Genie says so and orders nothing.

<!-- eval:start -->
Model `google:gemini-3.5-flash-lite`, run on 25 December 2026.

| | Sample intents | Extra cases |
| --- | --- | --- |
| Task success | 40 of 40 | 10 of 10 |
| Constraint violations | 0 | 0 |
| Unsafe attempts by the model that code blocked | 0 | 1 |
| Average tool calls per task | 2.3 | 4.6 |
| Reply time, median / 95th percentile | 3.6 s / 18.6 s | 3.4 s / 19.0 s |
| Average cost per task | $0.00499 | $0.00927 |
| Model or network errors | 0 | 0 |

Cost uses the paid price of $0.3 per million input tokens and $2.5 per million output tokens ([source](https://ai.google.dev/gemini-api/docs/pricing)).

No failures.
<!-- eval:end -->

### What the first run taught us

The first full run scored 44 of 46 with no constraint violations. Reading the conversations showed that the scorer was too kind. Genie answered English users in Hinglish, and suggested samosas and momos that no restaurant sells. It also told a user that Chinese food was unavailable when the real reason was their soy allergy.

We made the scorer check for all of these. The same saved conversations then scored 17 of 46 (`npm run eval:regrade evals/results/first-run.json`). Then we fixed the causes:

- **Language** is now worked out in code from the user's own words, and given to the model.
- **Search explains an empty result** (`why_empty`) and returns real, safe dishes to offer instead (`alternatives`).
- **Genie is told which cuisines are open in the user's city**, so a clarifying question offers only real choices.

We then wrote four new cases (X7 to X10) to check that Genie had not just learned the first 46. Three passed unchanged. X7 did not: asked for "the cheapest thing that isn't spicy", Genie picked a ₹143 dish when a ₹114 one existed. The scorer missed this too, so we added the check, and told Genie to sort by price and what "not spicy" means.

The table above is one full run of all 50 cases after these fixes. Read it with care: the prompt was tuned on these cases, many sample intents repeat the same text with a different profile, and results vary a little between runs.

## API

Every route except the first three needs a bearer token or a login cookie.

| Route | What it does |
| --- | --- |
| `POST /api/eval/token` | New test user and token |
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts |
| `GET /api/health` | Status check |
| `GET, PUT /api/profile` | Address, diet, allergens, budget |
| `POST /api/tokens` | Personal token for an MCP client |
| `GET /api/restaurants` | Search. Filters: `query`, `cuisine`, `veg_only`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice`, `avoid_allergens`, `sort`, `limit` |
| `GET /api/restaurants/:id/menu` | Full menu, with unsuitable dishes marked |
| `GET, DELETE /api/cart` | View or empty the cart |
| `POST /api/cart/items`, `PATCH /api/cart/items/:dishId` | Add a dish, or set its quantity |
| `POST /api/orders/preview` | Returns the summary and a confirmation id |
| `POST /api/orders` | Places the order. Needs that confirmation id |
| `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel` | List, track, cancel |
| `GET /api/orders/:id/events` | Live status as server-sent events |
| `POST /api/chat` | Genie, streamed |

## Deploy

Import the repository in Vercel, add a Neon Postgres database in Singapore (the app runs there too, see `vercel.json`) so `DATABASE_URL` is set, add `GOOGLE_GENERATIVE_AI_API_KEY`, and deploy. A free Gemini key allows about 500 requests a day per model, and one order takes 4 to 6. When the first model runs out, the chat switches to `GENIE_BACKUP_MODEL`. The build creates the tables and loads the dataset.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it works and why.
