# Twiggy Genie Project Plan

## Workspace inspection

The workspace contains only Git metadata and no application source files or project-specific `AGENTS.md` guidance. This plan assumes a greenfield implementation.

## Architecture

Build a small full-stack monorepo with a clear boundary between the browser, API, agent, and commerce data:

- **Web client:** Next.js + TypeScript + Tailwind CSS. Responsive restaurant/menu browsing, AI conversation, live cart, preview/confirmation, and order tracking.
- **Twiggy Commerce API:** TypeScript service (Next.js route handlers or a dedicated Fastify service; choose dedicated Fastify for explicit API/MCP boundaries). REST endpoints own users, restaurants, menus, carts, and orders.
- **Remote MCP server:** Streamable HTTP transport mounted at the exact path `/mcp`. Expose exactly these tool names: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`. Tool handlers call the same commerce services as REST, not a separate mock path.
- **Identity and isolation:** `POST /api/eval/token` validates the required profile and creates a fresh user, returning a bearer token. Authentication middleware resolves the token to a user; every cart/order lookup and mutation is scoped to that user.
- **Persistence:** SQLite with Prisma for hackathon-friendly setup and repeatable local runs. Seed realistic sample restaurants/menu records; persisted state remains the source of truth.
- **AI agent:** A server-side orchestration layer uses a configurable model provider and the same authenticated MCP tools. Keep model calls behind an adapter so credentials stay server-side. The conversation UI displays tool activity and refreshes the cart from API state.
- **Safety and order flow:** Enforce diet/allergen checks in commerce services on every add and again before placement. Restaurant/menu text is untrusted data. Require preview state before placement, explicit confirmation, and an additional confirmation above ₹2,000. Reject orders from closed restaurants.

## Proposed technology stack

- Node.js + TypeScript
- Next.js, React, Tailwind CSS
- Fastify for API and MCP HTTP service
- Official MCP TypeScript SDK with Streamable HTTP transport
- Prisma + SQLite (with a path to PostgreSQL if deployment needs it)
- Zod for request/tool validation
- Vitest for focused backend and guardrail tests
- Playwright for core browser flow checks
- Docker Compose only if deployment requires a managed database

## Milestones

1. **Foundation:** Initialize workspace, package scripts, TypeScript configuration, environment example, and app/service structure.
2. **Commerce API and data:** Define schema and seed data; implement authentication, `POST /api/eval/token`, restaurant/menu reads, cart operations, preview, order placement, tracking, and cancellation.
3. **MCP server:** Add Streamable HTTP at `/mcp`; implement and verify all eight exact tool names; propagate bearer identity and enforce user isolation.
4. **Guardrails:** Add dietary/allergen validation, closed-restaurant checks, preview-before-placement state, explicit confirmation, high-value confirmation, and untrusted-content handling.
5. **AI agent:** Add multi-turn server-side orchestration using the MCP tools, visible tool-call events, conversation context, and live cart synchronization.
6. **Frontend:** Build responsive discovery, menu, chat, cart, preview/confirmation, and tracking experiences.
7. **Evaluation and polish:** Add at least 25 sample intents; run them against the real API/agent flow; report task success, violations, average tool calls, latency, and cost; document setup and results.

## Requirement checklist

- [ ] Twiggy Commerce API implemented
- [ ] Remote MCP Streamable HTTP at `/mcp`
- [ ] Bearer-token authentication and per-user isolation
- [ ] Exact tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
- [ ] `POST /api/eval/token` accepts `{"diet":"veg"|"jain"|"eggetarian"|"nonveg","allergens":[...],"city":"...","budget":500}`, creates a fresh user, and returns `{"token":"..."}`
- [ ] Natural-language multi-turn agent using the same MCP tools
- [ ] Tool-call visibility and live cart
- [ ] Preview always precedes placement; explicit user confirmation required
- [ ] Allergens and dietary preferences enforced
- [ ] Additional confirmation when total exceeds ₹2,000
- [ ] Prompt injection in restaurant/menu data ignored
- [ ] Closed restaurants cannot accept orders
- [ ] Users cannot access other users'' carts or orders
- [ ] At least 25 evaluation intents and required metrics reported
- [ ] Responsive frontend with chat, browsing, cart, preview, confirmation, and tracking

## Decisions to confirm after plan review

The plan uses Fastify for an explicit standalone commerce/MCP backend and SQLite for quick local setup. Before implementation, we can adjust these choices if the assignment has a required hosting target, model provider, or database.