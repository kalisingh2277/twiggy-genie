# Twiggy Genie

Order food in plain words, from Twiggy's own chat or any AI assistant that speaks MCP. The safety rules (allergens, diet, confirmation, spending) are enforced in code, so no prompt or menu text can switch them off.

**Status:** the commerce backend, accounts and guardrails are done. The MCP server, Genie chat and evals come next.

## Run it locally

Needs Node 22 or later. No database setup is required: without `DATABASE_URL`, the app uses an embedded Postgres in `.data/`.

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # runs against an in-memory Postgres
```

To use a real Postgres, copy `.env.example` to `.env`, set `DATABASE_URL`, and run `npm run db:setup`. It creates the tables and loads the dataset, and is safe to run again.

## Get a test token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_...","expires_at":"..."}
```

Each call makes a new user with that profile. Send the token as `Authorization: Bearer <token>`. People with an account can create a personal token on the home page.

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

## Deploy

Import the repository in Vercel, add a Neon Postgres database so `DATABASE_URL` is set, and deploy. The build creates the tables and loads the dataset.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how it works and why.
