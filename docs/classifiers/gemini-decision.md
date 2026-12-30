# Gemini Decision 1

This page documents the deprecated `gemini-decision` preset, which sends
`google/gemini-decision-1`. For new setups, use `provider: "vercel"` with
`google/gemini-decision-2`; see [hosted decision models](../../packages/classifiers/README.md#hosted-decision-models).

Researched 2026-11-12 against Vercel's [announcement](https://vercel.com/changelog/gemini-decision-1-now-available-on-ai-gateway)
(published 2026-11-11), [TypeSafe API documentation](https://vercel.com/docs/ai-gateway/sdks-and-apis/typesafe),
[Choice documentation](https://vercel.com/docs/ai-gateway/modalities/decision#choice),
and the live [model catalog](https://ai-gateway.vercel.sh/v1/models), which lists
`google/gemini-decision-1` as an evaluation model with `max_tokens: 0`.
These are documentation and catalog checks, not a paid inference test.

## HTTP contract

The preset reuses `createSystemOneClassifier`:

- `POST https://ai-gateway.vercel.sh/typesafe/v1/systemone` (the `/typesafe`
  base URL alone is not the request path).
- `Authorization: Bearer <Vercel AI Gateway key>` and `Content-Type: application/json`.
  Google API keys are not Gateway credentials. The API also documents OIDC
  bearer authentication; the router does not acquire or refresh tokens.
- Request: `{model: "google/gemini-decision-1", state, questions: {effort:
  {type: "choice", instructions: "Select the reasoning effort for the next model call.",
  criteria: {low: "...", medium: "...", high: "..."}}}}`.
  The actual criteria contain exactly the target model's supported efforts and
  the shared descriptions. `state` is the existing bounded text state.
- Response: `{model, answers: {effort: {type: "choice", choice: "low",
  probabilities: {low: 0.7, medium: 0.2, high: 0.1}, confidence: 0.6}},
  usage: {input_tokens: 120, output_tokens: 0}}`. Only `answers.effort.choice`
  is consumed. Probabilities, confidence, usage, and provider metadata do not
  change routing or enter decision logs.
- Validation/authentication errors use `{message, error_type}` (for example
  `authentication_error`). Credits, unknown-model, and provider failures may
  instead use `{error: {message, type}}`. The transport discards both error
  bodies and categorizes by HTTP status: 401/403 auth, 429 rate limit, other
  4xx, and 5xx. Auth errors are not retried; rate limits and server failures
  follow the existing retry policy, respecting `Retry-After` and the shared deadline.

Missing, malformed, or off-menu choices use `classifier_invalid_output` fallback.
Timeout aborts the request; client cancellation propagates without fallback.
Redirects are rejected. Endpoint validation prevents accidentally sending the
Gateway credential to another host. Logs remain metadata only.

## Gemini Decision 2

`google/gemini-decision-2` uses the same Vercel provider and System One
contract: configure `provider: "vercel"` with
`model: "google/gemini-decision-2"`. The deprecated `gemini-decision` preset
still sends `google/gemini-decision-1` only.

Checked 2026-12-30 against Vercel's [announcement](https://vercel.com/changelog/gemini-decision-2-now-available-on-ai-gateway)
(published 2026-12-15), the [TypeSafe-compatible API documentation](https://vercel.com/docs/ai-gateway/sdks-and-apis/typesafe),
the [Decision documentation](https://vercel.com/docs/ai-gateway/modalities/decision),
and the live [model catalog](https://ai-gateway.vercel.sh/v1/models). These are
documentation and catalog checks, not a paid inference test.

- URL, authentication, request, and response shapes are the same as Decision 1
  above, with `model` set to `google/gemini-decision-2`. The effort question's
  criteria contain the target model's supported efforts and shared
  descriptions, so a compatible `choice` is consumed from
  `answers.effort.choice` as before.
- The catalog lists `google/gemini-decision-2` as an evaluation model with a
  262,144-token context window, `max_tokens: 0`, effort options `low`, `medium`,
  and `high`, text/image/PDF input, and $0.10 per 1M input tokens with no output
  charge; regional (`eu`, `us`) input pricing is $0.11 per 1M tokens. The router
  sends only the existing bounded text state and does not add multimodal input
  or effort/score routing.
- Decision 2 changes Boolean probability calibration and score confidence
  compared with Decision 1. The effort classifier reads only
  `answers.effort.choice`, so those fields do not change routing or enter
  decision logs.

## Configuration

See the [classifiers README](../../packages/classifiers/README.md#gemini-decision-1)
for provider settings and OpenCode, proxy, and Pi setup. The
[environment reference](../environment.md#classifier) describes the shared
classifier variables and classification deadline.

## Compatibility versus quality

Mocked transport tests verify the documented HTTP contract and failure handling.
They do not establish effort-selection quality. Before recommending this preset
or `google/gemini-decision-2` as a default, compare it with existing classifiers
and fixed effort on the same representative tasks, recording task success,
latency, total cost, selected efforts, and fallback rates. Live inference and
paid evaluation remain opt-in; none was performed for this integration, and
Decision 2's effort-selection quality is unvalidated until that evaluation
completes. This preset does not change the upstream generation model or add
multimodal state, confidence thresholds, Boolean routing, or score routing.
