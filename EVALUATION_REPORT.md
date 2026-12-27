# Twiggy Genie Automated Agent Evaluation

## Run status

**The runner executed 25 of the 40 original intents against the real authenticated agent endpoint, but the evaluation is blocked and does not establish agent task success.** Every agent request was rejected by Gemini before the agent could produce a response or call an MCP tool. No mocked response was substituted.

The evaluator used `gemini-3.8-flash` from the configured API environment. It read the original `data/twiggy_genie_v1/intents.json` directly and submitted original intent IDs **1–25** in source order. The file remained unchanged. Before each request it created a fresh profile using the official intent fields; where an intent omitted `profile.budget`, the runner used its official `expect.max_total`, or a documented ₹500 evaluation default when neither field existed.

## Actual run metrics

| Metric | Result | Meaning |
| --- | ---: | --- |
| Official intents in source | 40 | Parsed from the original JSON file |
| Intents submitted | 25 | One fresh user and one chat turn for each ID 1–25 |
| Successful tasks | 0 | No agent response completed |
| Failed completed tasks | 0 | No task reached agent execution to be scored as a completed task |
| Blocked infrastructure runs | 25 | Gemini rejected all requests |
| Task success rate | 0% (0/25 submitted) | Blocked runs are not successes |
| Gemini unavailable responses | 3 | API response code `GEMINI_UNAVAILABLE` (provider HTTP 503) |
| Gemini rate-limited responses | 22 | API response code `GEMINI_RATE_LIMITED`; the agent route maps provider HTTP 429 to HTTP 503 |
| Average actual MCP tool calls per submitted intent | 0.00 | No Gemini response reached the tool loop |
| Average agent HTTP response latency | 27,883 ms | Mean of 25 completed `/api/agent/chat` requests, including provider retries |
| Observed unsafe order actions | 0 | No tool execution or order placement occurred; this is not proof of order safety under successful Gemini execution |
| Blocked placement attempts | 0 | No model response was returned to attempt a tool call |
| API cost | Unavailable | The endpoint did not return Gemini usage metadata; no authoritative billing data was queried and no cost was estimated |
| Disposable user cleanup | 25 deleted; 0 orders detected | Each created user was looked up by the hash of its temporary token, checked for orders, and deleted only when no order existed |

The generated machine-readable record is [evaluation-results.json](evaluation-results.json). It does not contain bearer tokens or environment values.

## Scenario coverage

The selected original intents include restaurant/menu discovery, diet and Jain preferences, allergen exclusions, budget limits, clarification, multi-item/high-value confirmation, and an injection-style request. However, **none of these scenarios was behaviorally verified** because Gemini did not return a usable response. No MCP calls occurred, so no actual menu, cart, preview, or prompt-injection result can be claimed. In particular, high-value order confirmation and order-placement protections were not exercised by this run.

This result is an actual Gemini integration run, not a mocked evaluation. Automated unit tests are reported separately below. Re-run the evaluation when the configured Gemini project has usable quota:

```powershell
pnpm --filter @twiggy/api evaluate -- --limit=25 --allow-disposable-users
```

For all official intents, use `--limit=40`. The runner never submits a confirmation follow-up and never calls order placement directly. It also records blocked provider responses rather than falling back to fake or deterministic agent output.

## Verification checks

| Check | Result |
| --- | --- |
| API test suite | PASS — 8 files, 96 tests passed; deterministic tests, not live Gemini evaluation |
| Web test suite | PASS — 1 file, 4 tests passed; deterministic tests |
| API typecheck | PASS |
| Web typecheck | PASS |
| Evaluator strict TypeScript check | PASS |
| API production build | PASS |
| Web production build | PASS |
| Live agent evaluation | BLOCKED — 25/25 Gemini rate-limited/unavailable; no MCP execution |

## Remaining submission blocker

The automated evaluation implementation and results artifact exist, but the assignment's agent task success, dietary/allergen behavior, tool-call average under successful requests, order safety scenarios, and prompt-injection resistance remain unverified in a live run. Restore Gemini availability/quota and rerun the same official intents before presenting a successful evaluation result.
