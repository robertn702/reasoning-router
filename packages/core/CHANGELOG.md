# @reasoning-router/core

## 0.4.2

### Patch Changes

- 48d6201: Allow OpenCode plugin and proxy configuration to declare additional model profiles (`modelProfiles` and `REASONING_ROUTER_MODEL_PROFILES`) without a new release. Built-in profiles remain unchanged and configured IDs cannot collide with them.

## 0.4.1

### Patch Changes

- 7800517: Register `gpt-6.3-astra` (efforts low through max, base effort medium), so the OpenCode plugin and the proxy accept it on `/v1/responses` instead of returning a local `400`.

## 0.4.0

### Minor Changes

- 9922771: Add OpenCode plugin `profiles`: named aliases for wrapped models that append
  profile-specific `instructions` to the classifier's effort question, record
  `profile` on each `ReasoningDecision`, and reject classifiers that cannot accept
  instructions. Existing model aliases and their classifier requests are
  unchanged.

## 0.3.1

### Patch Changes

- f342ad8: Register `gpt-6.2-sol` (efforts low through max, base effort medium), so the OpenCode plugin and the proxy accept it on `/v1/responses` instead of returning a local `400`.

## 0.3.0

### Minor Changes

- e723936: Decision events now record the classifier model as `classifier_model` (the model the preset requested, omitted when the server chooses), alongside `classifier`.

## 0.2.0

### Minor Changes

- ef8932a: Remove `ModelProfile.fallbackEffort`. It was always `medium` and never chose the effort when classification failed; the classification policy's `fallbackEffort` (default `high`) does.

## 0.1.0

### Minor Changes

- 5c88c18: Initial alpha release.
