# Twiggy Genie Architecture

This document describes the implementation in this repository. It does not claim that a live Gemini request, external delivery, or payment has succeeded. The last automated agent evaluation is recorded in [EVALUATION_REPORT.md](EVALUATION_REPORT.md).

## System diagram

```mermaid
flowchart LR
  User[User] --> Browser[Next.js browser UI]
  Browser -->|Same-origin HTTP; HttpOnly cookie| WebRoutes[Next.js route handlers]
  WebRoutes -->|Bearer token forwarded server-side| Fastify[Fastify API]
  Fastify --> Auth[Authentication hook and user context]
  Fastify --> Conversation[Conversation service]
  Conversation --> Agent[Controlled agent loop]
  Agent <-->|Generate Content and structured function calls| Gemini[Google Gemini API]
  Agent --> McpClient[Authenticated MCP SDK client]
  McpClient -->|Bearer token; Streamable HTTP| McpEndpoint[Streamable HTTP /mcp]
  McpEndpoint --> McpServer[User-bound MCP server session]
  McpServer --> McpTools[8 registered MCP tools]
  McpTools --> Catalog[Catalog service]
  McpTools --> Cart[Cart service]
  McpTools --> Orders[Order service]
  Fastify --> Catalog
  Fastify --> Cart
  Fastify --> Orders
  Catalog --> Prisma[Prisma Client]
  Cart --> Prisma
  Orders --> Prisma
  Auth --> Prisma
  Prisma --> PostgreSQL[(PostgreSQL / Neon-compatible)]
```

## Full request flow

1. The user uses the browser UI in `apps/web/app/page.tsx`.
2. The browser calls same-origin Next.js route handlers under `apps/web/app/api/`. These handlers read the `twiggy_session` cookie server-side and forward its bearer token to Fastify. Client JavaScript does not receive the raw token.
3. Fastify's authentication hook hashes a bearer token through the auth service and looks up a user by the stored SHA-256 hash. The resolved user ID, city, budget, diet, and allergens become the authenticated request context.
4. `POST /api/agent/chat` validates the request and calls the in-memory `ConversationService`. That service serializes messages for one conversation and scopes the conversation to its owner.
5. The controlled agent loop sends conversation content and discovered MCP function declarations to the configured Gemini model using `@google/genai`.
6. Gemini's structured candidate `content.parts` are inspected for `functionCall` parts. Permitted calls are executed through the authenticated MCP client; actual MCP results are returned to Gemini for its next turn. Tool names and schemas are discovered from the MCP server.
7. The MCP client sends Streamable HTTP requests to the exact `/mcp` path with the same user's bearer token. The server validates the bearer token and binds each MCP session to that user.
8. MCP handlers call the shared catalog, cart, and order service functions. These services validate rules and query/mutate PostgreSQL through Prisma.
9. The API returns the assistant response, tool activity, results, and safe errors to the Next.js route. The route passes application data back to the browser, without the bearer token.

## Components and code locations

| Component | Location | Responsibility |
| --- | --- | --- |
| Next.js UI | `apps/web/app/page.tsx` | Food profile setup, chat, catalog cards, cart, preview and confirmation controls. |
| Session route | `apps/web/app/api/session/route.ts` | Creates a token through Fastify, stores it in an `HttpOnly`, `SameSite=Lax` cookie, checks and clears the session. Cookie is `Secure` in production. |
| Web backend proxy | `apps/web/app/api/_lib/backend.ts` | Reads the session cookie server-side and forwards it as `Authorization: Bearer`. |
| Fastify composition | `apps/api/src/api.ts` | Registers health, auth, catalog, cart, order, MCP, and agent routes. |
| Auth | `apps/api/src/services/auth.ts`, `apps/api/src/plugins/authentication.ts` | Validates profiles, generates random bearer tokens, stores SHA-256 hashes, and authenticates requests. |
| Catalog | `apps/api/src/services/catalog.ts` | Searches real seeded restaurants and returns diet/allergen-filtered menus. |
| Cart | `apps/api/src/services/cart.ts` | User-scoped cart CRUD, single-restaurant constraint, current open state, diet/allergen validation, and preview invalidation. |
| Orders | `apps/api/src/services/orders.ts` | Preview snapshots, confirmation checks, atomic order placement, tracking, and cancellation. |
| Gemini provider | `apps/api/src/services/geminiProvider.ts` | Server-side Generate Content calls, model config, structured response pass-through, safe error wrapping, and bounded transient 503 retry. HTTP 429 is not retried. |
| Agent | `apps/api/src/services/agent.ts` | Dynamic tool declarations and a bounded Gemini/MCP loop; blocks model-issued `place_order` and requires explicit selection for cart additions. |
| Conversations | `apps/api/src/services/conversations.ts` | In-memory user-scoped context, TTL, message cap, same-conversation serialization, and ordinary/high-value confirmation flow. |
| MCP | `apps/api/src/mcp/server.ts`, `apps/api/src/mcp/route.ts` | Official MCP TypeScript SDK tools and Streamable HTTP session handling on `/mcp`. |
| Database | `apps/api/prisma/schema.prisma` | PostgreSQL entities, relations, indexes, and constraints. |

## Authentication and isolation

- `POST /api/eval/token` accepts a strict JSON profile with diet `veg`, `jain`, `eggetarian`, or `nonveg`, an allergen string array, city, and positive integer budget. It creates a fresh user and returns a random bearer token once. PostgreSQL stores only the token's SHA-256 hash.
- Protected API routes resolve the token to a user before service calls. MCP requests use the same token; session records store the authenticated user ID, and another user cannot reuse a session.
- Cart, preview, confirmation, placement, tracking, and cancellation operations pass authenticated ownership to their service functions.
- The browser sees an authentication status, not the raw token. The token remains in the server-set cookie and is forwarded only by Next.js route handlers.
- Conversations and MCP sessions are held in process memory. They are not persisted across restarts and are not shared between API instances.

## API endpoint inventory

| Method and path | Auth | Source behavior |
| --- | --- | --- |
| `GET /health` | No | Returns API health JSON. |
| `POST /api/eval/token` | No | Strict evaluation profile; creates user and returns `{ token }`. |
| `GET /api/auth-check` | Bearer | Session identity check used by Next.js. |
| `GET /api/restaurants` | Bearer | Filters: `city`, `name`, `cuisine`, `open`, `ratingMin`, `ratingMax`, `priceBand`, `page`, `limit`. |
| `GET /api/restaurants/:restaurantId/menu` | Bearer | Filters: `diet`, `maxPrice`, `maxSpiceLevel`, `page`, `limit`; user's allergens are excluded from results. |
| `GET /api/cart` | Bearer | Returns the caller's cart and totals. |
| `POST /api/cart/items` | Bearer | Adds a dish ID and quantity. |
| `PATCH /api/cart/items/:dishId` | Bearer | Updates quantity. |
| `DELETE /api/cart/items/:dishId` | Bearer | Removes an item. |
| `POST /api/orders/preview` | Bearer | Creates a preview from the current cart. |
| `POST /api/orders/previews/:previewId/confirm` | Bearer | Accepts one action: `confirm` or `high_value_confirm`. |
| `POST /api/orders/previews/:previewId/place` | Bearer | Places an order only if existing confirmation and snapshot checks pass. |
| `GET /api/orders/:orderId` | Bearer | Tracks an order owned by the caller. |
| `POST /api/orders/:orderId/cancel` | Bearer | Requests cancellation if status permits. |
| `POST /api/agent/chat` | Bearer | Accepts `message` and optional UUID `conversationId`; responds with assistant text, activity, and tool results. |
| MCP transport at `/mcp` | Bearer | Streamable HTTP initialize, list tools, invoke tools, and session lifecycle requests. |

The Next.js API routes are server-side proxies for session, chat, cart, preview confirmation, and placement. The standalone catalog and tracking/cancellation endpoints exist in Fastify/MCP but do not all have dedicated frontend controls.

## MCP tools

The authenticated MCP server registers exactly these eight tools. Each tool uses the authenticated server-side user context; a model-supplied user ID is not identity proof.

| Tool | Service behavior |
| --- | --- |
| `search_restaurants` | Calls catalog restaurant search with city/name/cuisine/open/rating/price and pagination inputs. |
| `get_menu` | Calls catalog menu lookup for an original restaurant ID. A supplied `diet` argument overrides the saved diet for menu filtering; otherwise the saved diet is used. User allergen exclusions are always applied. |
| `add_to_cart` | Calls cart add service with an original dish ID and quantity. Cart service validates restaurant open state, diet, allergens, and one-restaurant rule. The agent also requires positive selection of the exact dish ID in the current user-authored message. |
| `view_cart` | Calls cart read service for the authenticated user. |
| `preview_order` | Calls the order preview service, which stores an expiring snapshot. |
| `place_order` | Calls the backend placement service. The Gemini loop blocks model-issued direct calls; the conversation confirmation path may invoke placement only after user-authored confirmations. |
| `track_order` | Calls order tracking with the authenticated owner ID and order ID. |
| `cancel_order` | Calls cancellation with authenticated owner ID; service accepts only cancellable states. |

The agent has bounded tool-call and model-turn limits. It returns tool calls, tool results, and safe tool errors in the activity response. Restaurant and menu results are treated as untrusted data by the agent instructions; backend validations remain the security boundary for cart/order operations.

## Database entities

PostgreSQL is accessed through Prisma. The schema contains:

| Entity | Stored data and relation |
| --- | --- |
| `User` | Unique token hash, city, budget; optional dietary profile and cart; orders and confirmations. |
| `DietaryPreference` | One per user; diet enum and PostgreSQL string array of excluded allergens. |
| `Restaurant` | Stable original ID and catalog fields: name, city, cuisine, coordinates, rating, hours, open state, and price band. |
| `Dish` | Stable original ID and restaurant FK; diet type, Jain flag, spice, allergens, price, prep minutes, and rating. Source/schema has no dish availability column. |
| `Cart` | One per user; optional restaurant relation. |
| `CartItem` | Cart/dish relations, quantity, and unit-price snapshot; unique cart/dish pair. |
| `Order` | User and restaurant ownership, status, total, timestamps, and item relations. |
| `OrderItem` | Dish relation plus order-time name, quantity, and unit-price snapshot. |
| `OrderConfirmation` | User/cart relations, optional order relation, cart snapshot hash, preview total, expiry, ordinary/high-value confirmation times, and consumed time. |

`apps/api/src/seed.ts` imports `restaurants.json` and `dishes.json` from `data/twiggy_genie_v1/`, checks for 120 restaurants and 3,000 dishes, and preserves IDs `R001`–`R120` and `D0001`–`D3000`. The original `intents.json` contains 40 supplied intents and is read by the evaluation runner, not imported into catalog tables.

## Order-confirmation safeguards

1. The user asks for an order preview. The agent calls `preview_order` and returns the actual restaurant, item list, quantities, prices, and total.
2. `OrderConfirmation` stores the owner, cart, snapshot hash, preview total, and expiry. Cart mutations invalidate outstanding previews.
3. Only an explicit, current user-authored confirmation matching the active preview records ordinary confirmation. Model text or tool results do not count as consent.
4. If the total exceeds ₹2,000, a separate later user-authored high-value confirmation is required. One message cannot set both timestamps.
5. Placement recomputes and checks ownership, expiry, consumed status, cart snapshot, restaurant state, prices, dietary preference, allergens, and required confirmations inside serializable transactions. Duplicate or stale previews are rejected.
6. Order placement writes a local PostgreSQL order. There is no payment, restaurant dispatch, or delivery integration in this repository.

The model loop cannot invoke `place_order` directly. The order service remains authoritative even if UI state or model output is incorrect.

## Known limitations and deployment notes

- Conversation and MCP session maps are in-memory. Restarting the API loses them; multiple API instances do not share them.
- User budget is stored and available to the agent; menu queries accept a maximum dish price. The current cart and order services do not enforce profile budget as a hard final total cap.
- Catalog menu requests accept a `diet` override. Cart mutations and order validation still enforce the saved user dietary preference; do not treat the menu filter as the final dietary enforcement boundary.
- The dataset/schema does not define a dish availability flag. Restaurant open status is enforced for cart and order actions.
- No payment or delivery API is configured. Tracking/status is the local order record's status.
- Model ID is configurable. `apps/api/.env.example` currently specifies `gemini-3.8-flash`; provider code's fallback when unset is `gemini-2.5-flash`. Neither implies current project access or remaining quota. HTTP 429 is returned without retry; transient 503 can be retried once.
- The API source reads `API_PORT`, not Render's `PORT`; a Render start command must map the platform `PORT` into `API_PORT` and bind `API_HOST=0.0.0.0`.
- Prisma migration files are absent. `prisma db push` is the current schema-sync command and should be a deliberate operation. Do not automatically seed or sync a production database without checking the target.
- The latest recorded 25-intent actual Gemini evaluation was blocked by 429/503 responses and had no successful task or MCP execution. See [EVALUATION_REPORT.md](EVALUATION_REPORT.md); do not represent the blocked run as a successful live evaluation.

## Verification commands

Run from the repository root:

```powershell
pnpm --filter @twiggy/api test
pnpm --filter @twiggy/api typecheck
pnpm --filter @twiggy/api build
pnpm --filter @twiggy/web test
pnpm --filter @twiggy/web typecheck
pnpm --filter @twiggy/web build
```

Last reported results: API 98 tests passed; web 4 tests passed; both typechecks and production builds passed. Automated provider and tool-loop tests are mocked unless a specific test states otherwise; they do not verify live Gemini availability.
