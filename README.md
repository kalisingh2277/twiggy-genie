# Twiggy Genie

Order food in plain words, from Twiggy's own chat or any AI assistant that speaks MCP. The safety rules (allergens, diet, confirmation, spending) are enforced in code, so no prompt or menu text can switch them off.

**Status:** the backend, MCP server and Genie chat are done. Evals with a real model come next.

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
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_...","expires_at":"..."}
```

Each call makes a new user with that profile. Send the token as `Authorization: Bearer <token>`. People with an account can create a personal token on the Connect page.

## Connect an MCP client

The server is at `/mcp`: Streamable HTTP, stateless, with a bearer token per user. Replace the address and token below.

**Cursor** (`.cursor/mcp.json`) and other clients that support headers:

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer twg_..." } } } }
```

**Claude Desktop** (`claude_desktop_config.json`), through the `mcp-remote` bridge:

```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization:${AUTH}"],
  "env": { "AUTH": "Bearer twg_..." }
} } }
```

**MCP Inspector:**

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http \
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

Import the repository in Vercel, add a Neon Postgres database so `DATABASE_URL` is set, add `GOOGLE_GENERATIVE_AI_API_KEY`, and deploy. The build creates the tables and loads the dataset.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it works and why.
