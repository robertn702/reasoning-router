# @reasoning-router/classifiers

## 0.10.0

### Minor Changes

- 69c7c35: Select compatible decision models by ID with the `vercel` and `openrouter` providers. The `jev` provider also accepts version pins such as `jev-1.16.0` on TypeSafe and still defaults to `jev-latest`.
  
  The `gemini-decision` preset and its TypeScript exports are deprecated. To migrate, keep your Gateway key, use `provider: "vercel"` with `model: "google/gemini-decision-1"`, and remove any classifier base URL. Decision logs will identify the classifier as `vercel`.

## 0.9.0

### Minor Changes

- 9922771: Add OpenCode plugin `profiles`: named aliases for wrapped models that append
  profile-specific `instructions` to the classifier's effort question, record
  `profile` on each `ReasoningDecision`, and reject classifiers that cannot accept
  instructions. Existing model aliases and their classifier requests are
  unchanged.

### Patch Changes

- Updated dependencies [9922771]
  - @reasoning-router/core@0.4.0

## 0.8.0

### Minor Changes

- e723936: Decision events now record the classifier model as `classifier_model` (the model the preset requested, omitted when the server chooses), alongside `classifier`.

### Patch Changes

- Updated dependencies [e723936]
  - @reasoning-router/core@0.3.0

## 0.7.0

### Minor Changes

- 9a6c5fc: Add the opt-in `gemini-decision` classifier preset for `google/gemini-decision-1`
  through Vercel AI Gateway's TypeSafe API, using a Gateway key and the existing
  classification deadline, retries, cancellation, and fallback policy. Defaults
  are unchanged; API compatibility is tested with mocked HTTP, while effort-selection
  quality and paid inference remain unevaluated.

## 0.6.0

### Minor Changes

- aec682a: Add the SGLang classifier (`provider: "sglang"`), which calls an SGLang server you run at `{baseUrl}/v1/systemone` (default `http://127.0.0.1:30000`) with an optional bearer key. SGLang requires a `model` it otherwise ignores, so an unset `model` is sent as `default`. Only API compatibility is verified, against SGLang v0.5.21's source with mocked tests; effort-decision quality is unvalidated.

## 0.5.0

### Minor Changes

- 1c449e2: Accept `clef-omni` as a Clef `model`, alongside `clef` and `clef-flash`. It calls `@cf/cloudflare/clef-omni` on Workers AI with the same request and envelope.
- a359865: Add the Liquid d1 classifier (`provider: "liquid"`), which calls Liquid AI's d1 decision model with the System One request at Liquid's API (`https://api.liquid.ai/decisions/v1/systemone`, the default; model `d1` or `d1:free`) or Vercel AI Gateway (`baseUrl: "https://ai-gateway.vercel.sh/typesafe"`; model `liquid/d1`). `apiKey` is required.
- dbdc499: Add the Microsoft-Decision-1 classifier (`provider: "microsoft-decision"`), which calls a Microsoft Foundry deployment at `{baseUrl}/providers/microsoft/v1/systemone` with the System One request. `baseUrl` (the HTTPS resource endpoint), `apiKey` (sent in an `api-key` header), and `model` (the deployment name) are required.

## 0.4.0

### Minor Changes

- 42f6f60: Add the CLM classifier (`provider: "clm"`), which calls a `clm-serve` server you run at `{baseUrl}/v1/systemone` (default `http://127.0.0.1:8700`), with Laya's connection rules. The optional `model` selects the CLM head (`clm-latest` by default). The proxy's `--help` text lists it.

## 0.3.0

### Minor Changes

- 7adde1f: Add the OpenAI Decisions classifier (`provider: "openai-decisions"`), which calls OpenAI's public-beta `POST /v1/decisions` with model `gpt-6-luna`. Base URLs are limited to the global, `us.`, and `eu.` OpenAI API roots. The proxy's `--help` lists the new provider.

## 0.2.0

### Minor Changes

- 0aebbf3: Add the Kev classifier (`provider: "kev"`), which calls a `kev.serve` server you run at `{baseUrl}/v1/systemone` (default `http://127.0.0.1:8008`), with Laya's connection rules. The proxy's `--help` text lists it.

## 0.1.1

### Patch Changes

- Updated dependencies [ef8932a]
  - @reasoning-router/core@0.2.0

## 0.1.0

### Minor Changes

- 5c88c18: Initial alpha release.

### Patch Changes

- Updated dependencies [5c88c18]
  - @reasoning-router/core@0.1.0
