# Twiggy Genie

## API environment

Copy `.env.example` to `apps/api/.env` and set `DATABASE_URL`. Set `GEMINI_API_KEY` to a Google AI Studio API key and optionally set `GEMINI_MODEL` (defaults to `gemini-2.5-flash`). Keep `apps/api/.env` private; it is ignored by Git.

## Gemini and MCP services

The API exposes a reusable server-side Gemini provider in `apps/api/src/services/geminiProvider.ts`. It reads the API key and model from environment variables and supports injected clients for deterministic tests. No API key is returned by the provider.

`apps/api/src/services/authenticatedMcpClient.ts` uses the official MCP TypeScript SDK client and Streamable HTTP transport. It forwards a caller's bearer token to the existing `/mcp` endpoint, discovers tools with `listTools`, checks that all eight Twiggy tools are available, and closes the session when finished. Commerce rules remain in the existing MCP tool and service code.

The authenticated chat route uses the Gemini provider and authenticated MCP client server-side. Automated tests mock both dependencies; no live Gemini call is part of the test suite.

The authenticated agent endpoint is `POST /api/agent/chat` with `{ "message": "...", "conversationId": "optional UUID" }`. Conversation context is stored in process memory, scoped to the authenticated user, and is lost when the API restarts. `AGENT_MAX_CONVERSATION_MESSAGES` and `AGENT_CONVERSATION_TTL_MS` control its size and inactivity timeout. Set `MCP_ENDPOINT` to the API's `/mcp` URL.

### Conversational order confirmation

The agent can create an order preview through MCP and returns the preview tool result (restaurant, item quantities, unit prices, and total) as activity. It does not call `place_order` through Gemini. Confirmation is accepted only from the current user-authored chat message and is tied to the preview ID captured from that conversation's actual preview result. For an ordinary order, use an explicit reply such as “I confirm this order.” For totals above ₹2,000, the first explicit confirmation records ordinary consent and the assistant then asks for a separate high-value confirmation; reply “I separately confirm this high-value order.” The API records these as distinct backend operations and only then invokes the existing placement service. Ambiguous replies do not place orders. Existing backend ownership, expiry, snapshot, dietary, allergen, and transaction checks remain authoritative.

## Run and verify the API

From the repository root:

```powershell
pnpm --filter @twiggy/api dev
```

The API listens at `http://localhost:4000`; MCP is at `http://localhost:4000/mcp`.

Run API checks:

```powershell
pnpm --filter @twiggy/api typecheck
pnpm --filter @twiggy/api test
pnpm --filter @twiggy/api build
```

## Run the web app

The Next.js app is at `http://localhost:3000`. Start the API and web app in separate terminals:

```powershell
pnpm --filter @twiggy/api dev
pnpm --filter @twiggy/web dev
```

The web server proxies authenticated requests to Fastify. The bearer token is stored in an HttpOnly cookie and is not returned to client-side JavaScript. The default backend address is `http://127.0.0.1:4000`; to change it, set `API_BASE_URL` in `apps/web/.env.local` (for example, `API_BASE_URL=http://127.0.0.1:4000`). Keep Gemini credentials only in `apps/api/.env`.

Restaurant, menu, cart, and preview cards are rendered from API/MCP results. Cart quantity and removal controls use the authenticated cart API. The preview panel sends ordinary and high-value confirmation as separate authenticated requests; the Place button stays disabled until the backend accepts every required confirmation.

Run web checks:

```powershell
pnpm --filter @twiggy/web typecheck
pnpm --filter @twiggy/web test
pnpm --filter @twiggy/web build
```

## Assignment and operations documents

- [Architecture](ARCHITECTURE.md)
- [Feature status](FEATURE_STATUS.md)
- [Test sessions](TEST_LOGINS.md)
- [AI usage log](AI_USAGE_LOG.md)
- [Evaluation status](EVALUATION_REPORT.md)
- [Final readiness audit](FINAL_READINESS_AUDIT.md)

### Reproduce the automated agent evaluation

The runner reads the original `data/twiggy_genie_v1/intents.json` without rewriting it and evaluates the first 25 intents by default. It sends each intent through the real evaluation-token and authenticated conversation HTTP endpoints, so actual Gemini/MCP activity is recorded. It does not use mocked responses. Gemini 429/503, MCP outages, and API preflight failures are recorded as blocked infrastructure runs. It submits only one user-authored turn per fresh conversation and never calls order placement directly; the agent's `place_order` tool remains blocked.

Start the API with its configured private `apps/api/.env`, then run from the repository root:

```powershell
pnpm --filter @twiggy/api evaluate -- --limit=25 --allow-disposable-users
```

Use `--limit=40` to run all supplied intents. The explicit disposable-user flag is required because the runner creates one temporary evaluation account per intent. It deletes only accounts created by that run and only when no order exists for them; if an order is unexpectedly detected, it retains that account and records a safety failure. The generated `evaluation-results.json` contains intent IDs, assistant/tool activity, observed checks, latency, cleanup state, and aggregate metrics. It never includes bearer tokens or environment values. Cost is `null` unless reliable usage and billing data are available; the runner does not estimate cost from unknown token counts.
