# Feature Status

| Area | Status | Evidence / limitation |
|---|---|---|
| Evaluation token and bearer authentication | Implemented | Zod contract, token hashing, authenticated routes, API tests. |
| Restaurant and menu APIs | Implemented | Seeded database queries, filters, pagination, catalog tests. |
| Cart operations | Implemented | User-scoped add/view/update/remove and diet/allergen/open checks. |
| Order previews and confirmations | Implemented | Expiring snapshots, distinct ordinary/high-value actions, serializable placement, order tests. |
| Remote MCP | Implemented | Streamable HTTP `/mcp`, exactly eight required tools, MCP tests. |
| Gemini provider and agent | Implemented, live availability variable | Gemini 3.8 Flash text/function checks passed; live agent turns have also returned provider 503s. |
| Agent conversations | Implemented | User-scoped in-memory context; resets when API restarts. |
| Next.js integration | Implemented | HttpOnly cookie proxies, actual session/cart read passed; agent calls can be blocked by Gemini 503. |
| Official catalog dataset | Verified | 120 restaurants, 3,000 dishes, 40 supplied intents; database counts match. |
| 25+ intent evaluation and metrics | Not verified | No evaluator/report with actual task success, violation, tool-call, latency, and cost measurements was found. |
| Deployment | Not done | No deployment performed. |
