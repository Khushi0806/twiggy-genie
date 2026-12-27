# Test Sessions

Twiggy Genie has no static username/password test account. `POST /api/eval/token` creates a fresh disposable user for each test with the requested diet, allergens, city, and budget.

Example request profile:

```json
{"diet":"veg","allergens":[],"city":"Bengaluru","budget":500}
```

For direct API tests, keep the returned bearer token in process memory or a protected local environment variable and do not print, commit, or paste it into a report. For the web app, submit the profile in the UI; the Next.js server places the token in an HttpOnly, SameSite cookie (Secure in production), and does not return it to JavaScript.

Every evaluation token creates a new user. Use disposable profiles and avoid order placement during verification. The seeded catalog is shared and should be treated as read-only.
