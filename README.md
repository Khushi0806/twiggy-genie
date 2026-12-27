# Twiggy Genie

Twiggy Genie is a food-ordering assistant built for the Twiggy Genie assignment. A user creates a food profile, asks for restaurants or dishes in natural language (English or Hinglish), and can browse real seeded catalog results, manage a cart, and request an order preview. The web app uses the Fastify API; the API uses Gemini and its authenticated MCP server for agent tool calls.

This repository contains the Next.js web app, Fastify API, Prisma schema, seed script, official assignment dataset directory, automated tests, and an agent evaluation runner. Order records are local application records: there is no payment processor or delivery-provider integration.

## System architecture

```mermaid
flowchart LR
  User[User] --> Browser[Next.js frontend]
  Browser -->|Same-origin route handlers; HttpOnly session cookie| API[Fastify API]
  API -->|Bearer-token identity lookup| Auth[Authentication and user context]
  API --> Agent[Conversation service and controlled Gemini agent]
  Agent <-->|Model request and structured response| Gemini[Google Gemini API]
  Agent --> MCPClient[Authenticated official MCP SDK client]
  MCPClient -->|Bearer token; Streamable HTTP| MCP[MCP server at /mcp]
  MCP --> Tools[Exactly eight authenticated MCP tools]
  Tools --> Commerce[Catalog, cart, and order services]
  API --> Commerce
  Commerce --> Prisma[Prisma Client]
  Prisma --> DB[(PostgreSQL, e.g. Neon)]
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full request flow, endpoint inventory, data models, and safety details.

## What happens on a chat request

1. The browser sends a message to a same-origin Next.js route. The raw bearer token is held in an `HttpOnly` cookie, so browser JavaScript cannot read it.
2. The Next.js route handler forwards the request and token to Fastify. The token is SHA-256 hashed for the PostgreSQL user lookup; the database stores the hash, not the bearer token.
3. Fastify gives the authenticated user context to the conversation service. Conversation history is kept in process memory and is isolated by user.
4. The agent sends the conversation to Gemini. It dynamically discovers MCP tools and executes permitted tool calls through the official MCP client.
5. The MCP server at `/mcp` authenticates the same bearer token, binds the MCP session to that user, and calls the existing catalog, cart, or order service.
6. Commerce services query or mutate PostgreSQL through Prisma. The API returns the assistant response and structured tool activity to the web app.

Restaurant and dish facts shown in the UI come from the database and tool results. Automated tests use mocks at service/provider boundaries; those tests do not prove live Gemini availability.

## Requirements

- Node.js 22 LTS is recommended. The repository does not currently pin a Node version; Prisma 6 has supported-version requirements, so avoid relying on a changing host default.
- Corepack and pnpm `10.12.1` (the exact version is declared in the root `package.json`).
- PostgreSQL. A local database or a Neon PostgreSQL database can be used through `DATABASE_URL`.
- A Google AI Studio API key for live Gemini requests. Model access and quota depend on the Google AI project; the repository cannot guarantee available quota.
- The original dataset at `data/twiggy_genie_v1/` to seed a fresh database. The seed script expects `restaurants.json` and `dishes.json`; the supplied intents file is `intents.json`.

## Local setup

Run these commands from the repository root in PowerShell:

```powershell
corepack enable
corepack prepare pnpm@10.12.1 --activate
pnpm install --frozen-lockfile
Copy-Item .env.example apps/api/.env
```

Edit `apps/api/.env` locally. Replace the example database value with a PostgreSQL connection string and set a private Gemini API key. Do not commit the file or paste its contents into logs or chat. `GEMINI_MODEL` is configurable; `.env.example` currently names `gemini-3.8-flash`. If `GEMINI_MODEL` is absent, the provider code defaults to `gemini-2.5-flash`. Neither value guarantees current availability or quota.

Generate Prisma Client and synchronize an empty development database:

```powershell
pnpm db:generate
pnpm db:push
pnpm --filter @twiggy/api seed
```

`db:push` runs `prisma db push`. This repository does not contain Prisma migration files. The seed script imports the original restaurant and dish records, preserves their IDs, skips duplicate IDs, and verifies counts and boundary IDs. Do not run schema synchronization or seeding against a database without first confirming it is the intended environment. If using an already seeded database whose schema is current, do not reseed it.

## Run locally

Start the API in one terminal:

```powershell
pnpm --filter @twiggy/api dev
```

Start the web app in another terminal:

```powershell
pnpm --filter @twiggy/web dev
```

Open `http://localhost:3000`. The API listens at `http://localhost:4000`; its health endpoint is `/health` and the authenticated MCP endpoint is `/mcp`.

The web server defaults to forwarding API requests to `http://127.0.0.1:4000`. To use a different API origin, put `API_BASE_URL` in `apps/web/.env.local`. This is a server-side web setting; do not put the Gemini key in the web environment.

## Environment variables

Use placeholders in private local or hosting configuration; never put real secrets in this document.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string used by Prisma. |
| `GEMINI_API_KEY` | For agent use | Private server-side Google Gen AI credential. |
| `GEMINI_MODEL` | Recommended | Model ID passed to Gemini Generate Content. Provider code defaults to `gemini-2.5-flash` if unset. |
| `MCP_ENDPOINT` | Recommended | Streamable HTTP MCP URL; local default is the API's `/mcp`. |
| `API_HOST` | Optional | Fastify bind host; defaults to `0.0.0.0`. |
| `API_PORT` | Optional | Fastify port; defaults to `4000`. Map Render's `PORT` to this variable when deploying. |
| `API_BASE_URL` | Optional, web server | Fastify base URL used by the Next.js route handlers. |
| `NEXT_PUBLIC_API_URL` | Optional fallback | Used by the web backend helper only when `API_BASE_URL` is unset; prefer `API_BASE_URL`. |
| `AGENT_MAX_CONVERSATION_MESSAGES` | Optional | Maximum in-memory conversation messages; default is 40. |
| `AGENT_CONVERSATION_TTL_MS` | Optional | Inactivity timeout for in-memory conversations; default is 1,800,000 ms (30 minutes). |

Example placeholder values (not credentials):

```dotenv
DATABASE_URL="postgresql://<user>:<password>@<postgres-host>:5432/<database>?sslmode=require"
GEMINI_API_KEY="<Google AI Studio API key>"
GEMINI_MODEL="<model ID enabled for your Google AI project>"
MCP_ENDPOINT="http://127.0.0.1:4000/mcp"
API_HOST="0.0.0.0"
API_PORT="4000"
API_BASE_URL="http://127.0.0.1:4000"
NEXT_PUBLIC_API_URL="http://127.0.0.1:4000"
AGENT_MAX_CONVERSATION_MESSAGES="40"
AGENT_CONVERSATION_TTL_MS="1800000"
```

## API and MCP reference

### HTTP endpoints

| Method and path | Authentication | Purpose |
| --- | --- | --- |
| `GET /health` | None | API health response. |
| `POST /api/eval/token` | None | Creates a new user from `{ diet, allergens, city, budget }`; diet is `veg`, `jain`, `eggetarian`, or `nonveg`; returns a bearer token once. |
| `GET /api/auth-check` | Bearer | Internal session check used by the web server. |
| `GET /api/restaurants` | Bearer | Search/filter restaurants by city, name, cuisine, open state, rating, price band, and pagination. |
| `GET /api/restaurants/:restaurantId/menu` | Bearer | Get a paginated restaurant menu with diet, allergen, price, and spice filtering. |
| `GET /api/cart` | Bearer | Read the authenticated user's cart. |
| `POST /api/cart/items` | Bearer | Add `{ dishId, quantity }`. |
| `PATCH /api/cart/items/:dishId` | Bearer | Change a cart item's quantity. |
| `DELETE /api/cart/items/:dishId` | Bearer | Remove a cart item. |
| `POST /api/orders/preview` | Bearer | Create an expiring preview for the current cart. |
| `POST /api/orders/previews/:previewId/confirm` | Bearer | Body `{ "action": "confirm" }` or `{ "action": "high_value_confirm" }`; each call records one distinct confirmation action. |
| `POST /api/orders/previews/:previewId/place` | Bearer | Place an order only when the backend's preview and confirmation checks pass. |
| `GET /api/orders/:orderId` | Bearer | Track an order belonging to the caller. |
| `POST /api/orders/:orderId/cancel` | Bearer | Cancel an owned order while its status allows cancellation. |
| `POST /api/agent/chat` | Bearer | Authenticated conversation request `{ message, conversationId? }`; returns assistant text and tool activity. |
| `POST /mcp` and MCP transport requests at `/mcp` | Bearer | Official MCP Streamable HTTP transport; session ID remains bound to its user. |

All catalog, cart, order, agent, and MCP requests require bearer authentication. Zod schemas validate request inputs. The web app normally calls same-origin Next.js route handlers, which forward the bearer token server-side.

### MCP tools

The MCP server exposes exactly these eight names:

1. `search_restaurants` — restaurant catalog search and filters.
2. `get_menu` — restaurant dishes filtered by the supplied `diet` argument when present (otherwise the authenticated profile), the user's allergen exclusions, and optional menu constraints.
3. `add_to_cart` — add a dataset dish ID and quantity, with backend diet/allergen/open-restaurant validation.
4. `view_cart` — show the authenticated user's cart and totals.
5. `preview_order` — create an expiring preview from the current cart.
6. `place_order` — backend operation requiring a valid preview and recorded confirmations; direct Gemini agent tool calls are blocked by the agent loop.
7. `track_order` — retrieve an order owned by the authenticated user.
8. `cancel_order` — cancel an owned order only in a cancellable status.

Tool schemas are discovered by the authenticated MCP client; commerce business logic stays in the existing service modules.

## Data model

Prisma stores these entities in PostgreSQL:

| Model | Purpose |
| --- | --- |
| `User` | User identity, hashed bearer token, city, and budget. |
| `DietaryPreference` | Diet and excluded allergen array, linked to a user. |
| `Restaurant` | Original restaurant ID and catalog fields such as city, cuisine, rating, hours, and open state. |
| `Dish` | Original dish ID, restaurant relation, veg type, Jain flag, allergens, spice, price, and preparation data. |
| `Cart` | One cart per user, optionally associated with one restaurant. |
| `CartItem` | Dish, quantity, and unit-price snapshot for a cart. |
| `Order` | Locally recorded order, owner, restaurant, total, and lifecycle status. |
| `OrderItem` | Item snapshot attached to an order. |
| `OrderConfirmation` | Preview snapshot hash, total, expiry, separate confirmation timestamps, consumption time, and optional order relation. |

The seed script preserves restaurant IDs `R001`–`R120` and dish IDs `D0001`–`D3000`. `intents.json` supplies 40 evaluation intents.

## Order and safety behavior

- The agent uses actual MCP results and treats restaurant/menu data as untrusted content.
- `add_to_cart` from the model loop is allowed only if the current user-authored message clearly selects the exact dish ID. Recommendations, tool results, and previous assistant output do not authorize the addition. Commerce services independently check dietary and allergen restrictions.
- Cart rules reject closed restaurants and mixing dishes from different restaurants. Preview and placement revalidate restaurant state, current prices, the saved dietary preference, allergens, ownership, and the cart snapshot. The catalog menu endpoint accepts an optional diet override; menu display filtering is not the final dietary enforcement boundary.
- Gemini cannot directly execute `place_order` in the agent loop. A preview is tied to the conversation's active preview result. The current user must explicitly confirm it; totals above ₹2,000 require a second, separate user confirmation. Backend routes and services remain authoritative.
- The stored user budget is available to the agent, and menu queries support `maxPrice`. The current cart/order service code does not enforce the user's profile budget as a hard total cap at placement; do not treat that profile value as a backend guarantee.
- `Dish` has no availability field in the Prisma schema, so the current API does not enforce a separate per-dish availability flag.
- Order placement creates a local database order only. No payment or delivery provider is integrated.

## Tests and builds

Run API checks from the repository root:

```powershell
pnpm --filter @twiggy/api test
pnpm --filter @twiggy/api typecheck
pnpm --filter @twiggy/api build
```

Run web checks:

```powershell
pnpm --filter @twiggy/web test
pnpm --filter @twiggy/web typecheck
pnpm --filter @twiggy/web build
```

The last reported verification was API **98 tests passed** and web **4 tests passed**, with both typechecks and production builds passing. Tests use mocks where stated in the test files; they are not live Gemini or live database proof.

### Agent evaluation

Run the reproducible evaluator against the first 25 official intents (it can be configured for all 40):

```powershell
pnpm --filter @twiggy/api evaluate -- --limit=25 --allow-disposable-users
```

The API must be running with valid private environment configuration and a seeded database. The runner calls the real token and conversation HTTP endpoints, creates a fresh user per intent, submits one chat turn, and deletes only those users when it verifies there is no order. It never submits order confirmation or directly calls placement. Results go to `evaluation-results.json`. At the latest documented run, all 25 requests were blocked by Gemini 429/503 responses; no MCP tool calls ran and no live task successes were recorded. See [EVALUATION_REPORT.md](EVALUATION_REPORT.md). Do not count that run as successful agent evaluation.

## Deployment architecture (Render example)

Use separate Render web services for the Next.js frontend and Fastify API, plus PostgreSQL (for example, Neon):

```mermaid
flowchart LR
  Browser[Browser] --> Web[Render Next.js service]
  Web -->|API_BASE_URL; HTTPS| API[Render Fastify service]
  API -->|MCP_ENDPOINT /mcp| API
  API --> Gemini[Google Gemini API]
  API --> DB[(PostgreSQL / Neon)]
```

There is no Render blueprint in this repository. For the API service, set the repository root as the service root and use these Linux commands:

```sh
corepack enable && corepack prepare pnpm@10.12.1 --activate && pnpm install --frozen-lockfile && pnpm --filter @twiggy/api prisma:generate && pnpm --filter @twiggy/api build
```

```sh
API_HOST=0.0.0.0 API_PORT="$PORT" pnpm --filter @twiggy/api exec node dist/server.js
```

The Fastify source reads `API_PORT`, not Render's `PORT`; this command maps Render's assigned port into the variable the source reads. Set `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `MCP_ENDPOINT` in the API service. The agent's MCP endpoint should point to that API's `/mcp` endpoint.

For the separate Next.js web service, use the repository root as its service root and set its server-side `API_BASE_URL` to the API service's HTTPS origin:

```sh
corepack enable && corepack prepare pnpm@10.12.1 --activate && pnpm install --frozen-lockfile && pnpm --filter @twiggy/web build
```

```sh
pnpm --filter @twiggy/web exec next start -p "$PORT"
```

Keep keys and database credentials in Render's private environment settings; the web service does not need `GEMINI_API_KEY` or `DATABASE_URL`.

The repository has no Prisma migration directory. Schema synchronization (`pnpm --filter @twiggy/api prisma:push`) should be a deliberate database operation, not an automatic app-start command. Conversation and MCP session state are in memory; restarts or multiple API instances can lose state or split sessions. Use a single API instance for the current in-memory design unless that state is moved to shared persistence.

## More project documents

- [Architecture details](ARCHITECTURE.md)
- [Feature status](FEATURE_STATUS.md)
- [Test sessions](TEST_LOGINS.md)
- [AI usage log](AI_USAGE_LOG.md)
- [Evaluation report](EVALUATION_REPORT.md)
- [Final readiness audit](FINAL_READINESS_AUDIT.md)
