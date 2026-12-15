---
"@reasoning-router/core": minor
"@reasoning-router/classifiers": minor
"@reasoning-router/opencode": minor
---

Add OpenCode plugin `profiles`: named aliases for wrapped models that append
profile-specific `instructions` to the classifier's effort question, record
`profile` on each `ReasoningDecision`, and reject classifiers that cannot accept
instructions. Existing model aliases and their classifier requests are
unchanged.
