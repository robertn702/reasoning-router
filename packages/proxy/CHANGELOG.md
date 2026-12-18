# @reasoning-router/proxy

## 0.2.0

### Minor Changes

- aa9e4e5: Add `reasoning-router feedback "<message>"`, which drafts a GitHub issue on `robertn702/reasoning-router`. It previews by default (title, body, a prefilled new-issue URL, and a `gh issue create` command) and never runs `gh`; only `--post` submits the issue through the GitHub CLI.

## 0.1.15

### Patch Changes

- Updated dependencies [69c7c35]
  - @reasoning-router/classifiers@0.10.0

## 0.1.14

### Patch Changes

- 48d6201: Allow OpenCode plugin and proxy configuration to declare additional model profiles (`modelProfiles` and `REASONING_ROUTER_MODEL_PROFILES`) without a new release. Built-in profiles remain unchanged and configured IDs cannot collide with them.
- Updated dependencies [48d6201]
  - @reasoning-router/core@0.4.2

## 0.1.13

### Patch Changes

- 7800517: Register `gpt-6.3-astra` (efforts low through max, base effort medium), so the OpenCode plugin and the proxy accept it on `/v1/responses` instead of returning a local `400`.
- Updated dependencies [7800517]
  - @reasoning-router/core@0.4.1

## 0.1.12

### Patch Changes

- Updated dependencies [9922771]
  - @reasoning-router/core@0.4.0
  - @reasoning-router/classifiers@0.9.0

## 0.1.11

### Patch Changes

- f342ad8: Register `gpt-6.2-sol` (efforts low through max, base effort medium), so the OpenCode plugin and the proxy accept it on `/v1/responses` instead of returning a local `400`.
- Updated dependencies [f342ad8]
  - @reasoning-router/core@0.3.1

## 0.1.10

### Patch Changes

- e723936: Decision events now record the classifier model as `classifier_model` (the model the preset requested, omitted when the server chooses), alongside `classifier`.
- Updated dependencies [e723936]
  - @reasoning-router/core@0.3.0
  - @reasoning-router/classifiers@0.8.0

## 0.1.9

### Patch Changes

- 9a6c5fc: Add the opt-in `gemini-decision` classifier preset for `google/gemini-decision-1`
  through Vercel AI Gateway's TypeSafe API, using a Gateway key and the existing
  classification deadline, retries, cancellation, and fallback policy. Defaults
  are unchanged; API compatibility is tested with mocked HTTP, while effort-selection
  quality and paid inference remain unevaluated.
- Updated dependencies [9a6c5fc]
  - @reasoning-router/classifiers@0.7.0

## 0.1.8

### Patch Changes

- 4565361: The proxy now matches routes on the request path and ignores the query string, so `GET /v1/models?client_version=1` (sent by Codex when it refreshes its model catalog) returns the upstream model list instead of 404. `/health`, `/ready`, `/v1/responses`, and `/v1/messages` match the same way. Unknown paths still return the same 404.

## 0.1.7

### Patch Changes

- Updated dependencies [aec682a]
  - @reasoning-router/classifiers@0.6.0

## 0.1.6

### Patch Changes

- 3cb45c1: `--help` lists the bundled classifier providers from the registry and links to the classifiers README for per-provider settings, instead of repeating each provider's defaults.
- Updated dependencies [1c449e2]
- Updated dependencies [a359865]
- Updated dependencies [dbdc499]
  - @reasoning-router/classifiers@0.5.0

## 0.1.5

### Patch Changes

- ebb839b: Raise the default request-body limit (`maxRequestBytes` and `REASONING_ROUTER_MAX_REQUEST_BYTES`) from 1 MiB to 32 MiB. Agent sessions that read several images exceeded 1 MiB and failed with `413 request_too_large` before reaching the provider.

## 0.1.4

### Patch Changes

- 42f6f60: Add the CLM classifier (`provider: "clm"`), which calls a `clm-serve` server you run at `{baseUrl}/v1/systemone` (default `http://127.0.0.1:8700`), with Laya's connection rules. The optional `model` selects the CLM head (`clm-latest` by default). The proxy's `--help` text lists it.
- Updated dependencies [42f6f60]
  - @reasoning-router/classifiers@0.4.0

## 0.1.3

### Patch Changes

- 7adde1f: Add the OpenAI Decisions classifier (`provider: "openai-decisions"`), which calls OpenAI's public-beta `POST /v1/decisions` with model `gpt-6-luna`. Base URLs are limited to the global, `us.`, and `eu.` OpenAI API roots. The proxy's `--help` lists the new provider.
- Updated dependencies [7adde1f]
  - @reasoning-router/classifiers@0.3.0

## 0.1.2

### Patch Changes

- 0aebbf3: Add the Kev classifier (`provider: "kev"`), which calls a `kev.serve` server you run at `{baseUrl}/v1/systemone` (default `http://127.0.0.1:8008`), with Laya's connection rules. The proxy's `--help` text lists it.
- Updated dependencies [0aebbf3]
  - @reasoning-router/classifiers@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [ef8932a]
  - @reasoning-router/core@0.2.0
  - @reasoning-router/classifiers@0.1.1

## 0.1.0

### Minor Changes

- 5c88c18: Initial alpha release.

### Patch Changes

- Updated dependencies [5c88c18]
  - @reasoning-router/core@0.1.0
  - @reasoning-router/classifiers@0.1.0
