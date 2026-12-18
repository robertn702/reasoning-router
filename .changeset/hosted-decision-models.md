---
"@reasoning-router/classifiers": minor
---

Select compatible decision models by ID with the `vercel` and `openrouter` providers. The `jev` provider also accepts version pins such as `jev-1.16.0` on TypeSafe and still defaults to `jev-latest`.

The `gemini-decision` preset and its TypeScript exports are deprecated. To migrate, keep your Gateway key, use `provider: "vercel"` with `model: "google/gemini-decision-1"`, and remove any classifier base URL. Decision logs will identify the classifier as `vercel`.
