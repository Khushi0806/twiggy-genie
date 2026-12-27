# Twiggy Genie Architecture

## Request path

```mermaid
flowchart LR
  Browser[Next.js browser UI] -->|same-origin requests, HttpOnly session cookie| Web[Next.js route handlers]
  Web -->|Bearer token held server-side| API[Fastify Commerce API]
  API --> Auth[Token hash authentication]
  API --> Agent[Conversation service and controlled agent loop]
  Agent --> Gemini[Google Gemini API]
  Agent --> MCP[Authenticated MCP client]
  MCP -->|Streamable HTTP /mcp| Tools[Eight authenticated MCP tools]
  Tools --> Services[Catalog, cart, and order services]
  Services --> DB[(PostgreSQL / Prisma)]
```

## Components

- `apps/web` is a Next.js 15 and React 19 app. It keeps the raw evaluation bearer token in an HttpOnly cookie. Route handlers forward it to Fastify; client JavaScript receives only application data.
- `apps/api` is a Fastify API. `POST /api/eval/token` creates a new user and stores only a SHA-256 token hash. Authenticated requests resolve the user from that hash.
- The remote MCP endpoint is exactly `/mcp` and uses the official MCP TypeScript SDK Streamable HTTP transport. Each session is bound to the authenticated user. It exposes exactly `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
- The Gemini provider and agent run in the API process. The agent discovers MCP schemas dynamically and sends tool calls only through the authenticated MCP client. Model calls and the API key remain server-side.
- Prisma stores users, preferences, seeded catalog data, carts, orders, and order confirmations in PostgreSQL. The local deployment configuration can use Neon through `DATABASE_URL`.
- Conversation history is currently in process memory. It is user-scoped, expires after inactivity, and is lost on API restart.

## Order safety

Preview creation snapshots the cart and stores an expiring confirmation record. The confirmation API has distinct `confirm` and `high_value_confirm` actions. The API validates ownership, expiry, cart snapshot, restaurant status, dietary rules, allergens, and prices again before placement. The web UI keeps the Place button disabled until the backend accepts the required actions; the placement endpoint remains authoritative.

## Data flow

The seed script reads the original files in `data/twiggy_genie_v1/` and preserves restaurant IDs `R001`–`R120` and dish IDs `D0001`–`D3000`. No application code contains fallback restaurant or dish records.
