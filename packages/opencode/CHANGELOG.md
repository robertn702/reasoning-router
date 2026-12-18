# @reasoning-router/opencode

## 0.2.3

### Patch Changes

- Updated dependencies [69c7c35]
  - @reasoning-router/classifiers@0.10.0

## 0.2.2

### Patch Changes

- 48d6201: Allow OpenCode plugin and proxy configuration to declare additional model profiles (`modelProfiles` and `REASONING_ROUTER_MODEL_PROFILES`) without a new release. Built-in profiles remain unchanged and configured IDs cannot collide with them.
- Updated dependencies [48d6201]
  - @reasoning-router/core@0.4.2

## 0.2.1

### Patch Changes

- 7800517: Register `gpt-6.3-astra` (efforts low through max, base effort medium), so the OpenCode plugin and the proxy accept it on `/v1/responses` instead of returning a local `400`.
- Updated dependencies [7800517]
  - @reasoning-router/core@0.4.1

## 0.2.0

### Minor Changes

- 9922771: Add OpenCode plugin `profiles`: named aliases for wrapped models that append
  profile-specific `instructions` to the classifier's effort question, record
  `profile` on each `ReasoningDecision`, and reject classifiers that cannot accept
  instructions. Existing model aliases and their classifier requests are
  unchanged.

### Patch Changes

- Updated dependencies [9922771]
  - @reasoning-router/core@0.4.0
  - @reasoning-router/classifiers@0.9.0

## 0.1.12

### Patch Changes

- f342ad8: Register `gpt-6.2-sol` (efforts low through max, base effort medium), so the OpenCode plugin and the proxy accept it on `/v1/responses` instead of returning a local `400`.
- Updated dependencies [f342ad8]
  - @reasoning-router/core@0.3.1

## 0.1.11

### Patch Changes

- e723936: Decision events now record the classifier model as `classifier_model` (the model the preset requested, omitted when the server chooses), alongside `classifier`.
- Updated dependencies [e723936]
  - @reasoning-router/core@0.3.0
  - @reasoning-router/classifiers@0.8.0

## 0.1.10

### Patch Changes

- 9a6c5fc: Add the opt-in `gemini-decision` classifier preset for `google/gemini-decision-1`
  through Vercel AI Gateway's TypeSafe API, using a Gateway key and the existing
  classification deadline, retries, cancellation, and fallback policy. Defaults
  are unchanged; API compatibility is tested with mocked HTTP, while effort-selection
  quality and paid inference remain unevaluated.
- Updated dependencies [9a6c5fc]
  - @reasoning-router/classifiers@0.7.0

## 0.1.9

### Patch Changes

- 693909a: Aliases now advertise their source model's input and output capabilities explicitly, so OpenCode sends PDF attachments to aliases whose source accepts PDFs. Before the source resolves, or if it never does, an alias advertises text only instead of text and image.

## 0.1.8

### Patch Changes

- Updated dependencies [aec682a]
  - @reasoning-router/classifiers@0.6.0

## 0.1.7

### Patch Changes

- Updated dependencies [1c449e2]
- Updated dependencies [a359865]
- Updated dependencies [dbdc499]
  - @reasoning-router/classifiers@0.5.0

## 0.1.6

### Patch Changes

- ebb839b: Raise the default request-body limit (`maxRequestBytes` and `REASONING_ROUTER_MAX_REQUEST_BYTES`) from 1 MiB to 32 MiB. Agent sessions that read several images exceeded 1 MiB and failed with `413 request_too_large` before reaching the provider.

## 0.1.5

### Patch Changes

- Updated dependencies [42f6f60]
  - @reasoning-router/classifiers@0.4.0

## 0.1.4

### Patch Changes

- Updated dependencies [7adde1f]
  - @reasoning-router/classifiers@0.3.0

## 0.1.3

### Patch Changes

- Updated dependencies [0aebbf3]
  - @reasoning-router/classifiers@0.2.0

## 0.1.2

### Patch Changes

- Updated dependencies [ef8932a]
  - @reasoning-router/core@0.2.0
  - @reasoning-router/classifiers@0.1.1

## 0.1.1

### Patch Changes

- 538a874: Log the caller's `x-reasoning-router-turn-id` (or `x-opencode-turn-id`) header as `turn_id` on primary requests, falling back to a random UUID only when the header is missing or not a UUID.

## 0.1.0

### Minor Changes

- 5c88c18: Initial alpha release.

### Patch Changes

- Updated dependencies [5c88c18]
  - @reasoning-router/core@0.1.0
  - @reasoning-router/classifiers@0.1.0
