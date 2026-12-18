---
"@reasoning-router/core": patch
"@reasoning-router/opencode": patch
"@reasoning-router/proxy": patch
---

Allow OpenCode plugin and proxy configuration to declare additional model profiles (`modelProfiles` and `REASONING_ROUTER_MODEL_PROFILES`) without a new release. Built-in profiles remain unchanged and configured IDs cannot collide with them.
