# AI Usage Log

## Runtime AI

- Provider: Google Gemini API through the official `@google/genai` SDK.
- Configured model: `gemini-3.8-flash` (read from private API environment configuration).
- Model requests are made server-side by `apps/api/src/services/geminiProvider.ts`. The API key is not sent to the browser.
- The controlled agent receives MCP tool declarations and actual results. It is instructed to treat catalog content as untrusted data. Backend services, not model text, enforce dietary, allergen, cart, and order rules.
- Conversation content is kept in user-scoped process memory. This implementation does not persist chat transcripts to the database.
- Bearer tokens and API keys are not included in returned tool activity. The frontend stores its session bearer only in an HttpOnly cookie.

## Verification record

- Live Gemini 3.8 Flash text generation and function calling each succeeded in minimal checks.
- Live agent and MCP scenarios have partially succeeded; provider 503 `UNAVAILABLE` responses prevented some restaurant-search and Hinglish scenarios.
- Automated provider/agent tests are mocked and are not recorded as live model evidence.
- No claim is made that every evaluation intent has been run.
