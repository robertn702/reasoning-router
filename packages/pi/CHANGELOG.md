# @reasoning-router/pi

## 0.2.4

### Patch Changes

- Updated dependencies [69c7c35]
  - @reasoning-router/classifiers@0.10.0

## 0.2.3

### Patch Changes

- Updated dependencies [9922771]
  - @reasoning-router/core@0.4.0
  - @reasoning-router/classifiers@0.9.0

## 0.2.2

### Patch Changes

- e723936: Decision events now record the classifier model as `classifier_model` (the model the preset requested, omitted when the server chooses), alongside `classifier`.
- Updated dependencies [e723936]
  - @reasoning-router/core@0.3.0
  - @reasoning-router/classifiers@0.8.0

## 0.2.1

### Patch Changes

- 9a6c5fc: Add the opt-in `gemini-decision` classifier preset for `google/gemini-decision-1`
  through Vercel AI Gateway's TypeSafe API, using a Gateway key and the existing
  classification deadline, retries, cancellation, and fallback policy. Defaults
  are unchanged; API compatibility is tested with mocked HTTP, while effort-selection
  quality and paid inference remain unevaluated.
- Updated dependencies [9a6c5fc]
  - @reasoning-router/classifiers@0.7.0

## 0.2.0

### Minor Changes

- 327ce5d: Route OpenAI GPT-6 models (`reasoning-router/gpt-6-sol` and others) to the `openai` provider on a Pi that sends `configuration_update` items (pi#10930), gated on `compat.supportsMidConvoEffort`. Older Pi, and Sign in with ChatGPT, are rejected with `unsupported_model`.

## 0.1.6

### Patch Changes

- Updated dependencies [aec682a]
  - @reasoning-router/classifiers@0.6.0

## 0.1.5

### Patch Changes

- Updated dependencies [1c449e2]
- Updated dependencies [a359865]
- Updated dependencies [dbdc499]
  - @reasoning-router/classifiers@0.5.0

## 0.1.4

### Patch Changes

- Updated dependencies [42f6f60]
  - @reasoning-router/classifiers@0.4.0

## 0.1.3

### Patch Changes

- Updated dependencies [7adde1f]
  - @reasoning-router/classifiers@0.3.0

## 0.1.2

### Patch Changes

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
