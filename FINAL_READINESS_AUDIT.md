# Twiggy Genie Final Assignment Readiness Audit

## Executive result

**Not ready for final submission yet.** Core backend, dataset, security boundaries, and frontend build checks pass. The evaluation runner and required evaluation metrics are missing, and Gemini-dependent live agent scenarios remain incomplete because the provider returned HTTP 503. No order was placed and no production data was changed during this audit.

## Security audit

| Requirement | Status | Evidence |
|---|---|---|
| Bearer is not exposed to browser JavaScript or a response body | **PASS** | `apps/web/app/api/session/route.ts` removes `token` from the JSON response and sets the cookie server-side. `apps/web/app/api/_lib/backend.ts` forwards it from the server. A live Next-to-Fastify session request returned `{authenticated:true}` with an HttpOnly cookie and no token in the body. |
| No token in local/session storage | **PASS** | Frontend search found only `sessionStorage` use for the conversation UUID; the bearer is never put there. |
| Cookie flags | **PASS** | Cookie is HttpOnly, `SameSite=Lax`, path `/`, and Secure when `NODE_ENV=production`. Production and development cookie behavior is covered by web proxy tests. |
| User isolation | **PASS (implementation/tests)** | Authentication resolves user from the SHA-256 token hash. Cart queries/mutations are user-scoped; previews and orders check owner IDs; MCP sessions store and enforce their bound user. API regression tests cover isolation. Automated tests use mocks at service/Prisma boundaries. |
| Secrets in repository | **PASS with repository caveat** | `apps/api/.env` is ignored by `.gitignore`; a credential-pattern scan found no API key or database URL credential pattern in project files. This repository currently has no commits and zero tracked files, so there is no committed history to inspect; keep the private `.env` out of the first commit. |
| Prompt injection and food restrictions | **PASS (implementation/tests)** | Agent prompt identifies restaurant/menu content as untrusted; tool data is passed as untrusted content. Server catalog/cart/order services enforce diet and allergen restrictions and open status. Regression tests include injected catalog text and dietary/allergen cases. The live model behavior was not verified for every injection case. |

## Assignment requirements

| Requirement | Status | Evidence |
|---|---|---|
| Exact `POST /api/eval/token` contract | **PASS** | Strict Zod schema requires `diet`, `allergens`, `city`, and `budget`; `nonveg` is accepted exactly. Auth tests verify extra/incorrect values are rejected and the raw token is returned only on creation while a hash is stored. |
| Exact `/mcp`, Streamable HTTP, eight tools | **PASS (implementation/tests)** | Fastify registers `app.all("/mcp")` with the official SDK Streamable HTTP server transport. Required tool names are registered exactly in `apps/api/src/mcp/server.ts`; MCP tests verify discovery and invocation. Tool/service unit boundaries are mocked in automated tests. |
| Official dataset and IDs | **PASS** | Source JSON/CSV and README report 120 restaurants, 3,000 dishes, 40 intents. Read-only Neon query returned 120 restaurants and 3,000 dishes, boundary IDs `R001`/`R120`, `D0001`/`D3000`, and 120 restaurant IDs represented among dish rows. Source relationships have 25 dishes per restaurant and no orphan dishes. |
| Cart, preview, confirmation, placement, tracking, cancellation | **PASS (implementation/tests)** | Authenticated routes and services exist; API suite covers these lifecycle operations. No real order was placed during this audit. |
| ₹2,000 separate confirmation | **PASS (backend)** | A disposable ₹2,058 preview was tested through actual MCP/Neon and authenticated order API: high-value first returned 409, ordinary returned 200, placement before high-value returned 409, then the separate high-value action returned 200. Placement was not called again after both confirmations. |
| Closed restaurants cannot accept orders | **PASS (implementation/tests)** | Cart and order validation reject closed restaurants; catalog/cart tests cover closed-state behavior. No live order attempt was made. |
| At least 25 evaluation intents and metrics | **NOT VERIFIED — critical** | The official dataset contains 40 supplied intents, but no evaluation runner or completed report exists. Task success, violations, average tool calls, latency, and cost have not been measured. `EVALUATION_REPORT.md` states this plainly. |
| Required project documentation | **PASS** | `README.md`, `ARCHITECTURE.md`, `.env.example`, `TEST_LOGINS.md`, `FEATURE_STATUS.md`, and `AI_USAGE_LOG.md` are present. Test users are dynamically created; no static credential is documented. |

## Frontend audit

| Requirement | Status | Evidence |
|---|---|---|
| Visible controls have actions | **PASS by code inspection** | Setup, quick prompts, chat send, catalog selection, cart quantity/removal, preview, confirmation, placement, refresh, and new-profile controls are wired. Quick prompt controls disable during an in-flight turn; a new profile clears the prior conversation ID. |
| Cart quantities and totals | **PASS (implementation/live read)** | UI cart mutations use authenticated cart API routes and display backend-provided line totals/subtotal/total. Live frontend proxy cart read returned 200 and an empty disposable cart. |
| Actual preview and separate confirmation UI | **PASS by implementation; full live UI flow NOT VERIFIED** | Preview is rendered from actual agent tool result. Ordinary and high-value confirmations call separate authenticated backend actions; Place stays disabled until required confirmations succeed. Live agent preview through the frontend was blocked by Gemini 503; no order was placed. |
| Loading, empty, API/model error states | **PASS by implementation** | Loading indicator, empty cart, form/API errors, tool activity, and safe 503 error are handled. Live Next-to-Fastify chat returned `GEMINI_UNAVAILABLE` with no tool activity. |
| Responsive/accessibility | **PASS by code inspection; manual verification NOT DONE** | CSS includes tablet/mobile breakpoints, reduced-motion support, form labels and accessible control names. No manual device-size, keyboard-only, or screen-reader audit was run. |

## Verification results

| Command | Result |
|---|---|
| `pnpm --filter @twiggy/api typecheck` | **PASS** |
| `pnpm --filter @twiggy/api test` | **PASS — 96 tests, 8 files** |
| `pnpm --filter @twiggy/api build` | **PASS** |
| `pnpm --filter @twiggy/api exec prisma validate` | **PASS — schema valid** |
| `pnpm --filter @twiggy/web typecheck` | **PASS** |
| `pnpm --filter @twiggy/web test` | **PASS — 4 tests** |
| `pnpm --filter @twiggy/web build` | **PASS** |

Automated API and web tests are deterministic tests using mocked service/Prisma or Fastify boundaries where applicable. They are not counted as live Gemini, MCP, or database verification. Separate live evidence is stated above.

## Critical work required before submission

1. Implement and run an evaluation runner over at least 25 supplied intents using disposable users. Record actual success/violation counts, average tool calls, latency, and cost. Do not infer metrics from mocked tests.
2. Repeat live agent restaurant search and Hinglish checks after Gemini 3.8 Flash is stable. The latest agent request returned HTTP 503 `GEMINI_UNAVAILABLE`; the provider reported `UNAVAILABLE`/high demand. No MCP call occurred on that failed turn.
3. Complete a live frontend preview/confirmation check without calling placement. Existing backend confirmation checks passed, but the complete frontend-to-agent order workflow was not live-verified.

No deployment, real order placement, payment, delivery, seed, or database write was performed as part of this audit. The database query run here was read-only and checked counts and boundary IDs. Earlier disposable-user order-safety checks are labeled separately above.
