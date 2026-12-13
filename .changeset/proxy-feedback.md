---
"@reasoning-router/proxy": minor
---

Add `reasoning-router feedback "<message>"`, which drafts a GitHub issue on `robertn702/reasoning-router`. It previews by default (title, body, a prefilled new-issue URL, and a `gh issue create` command) and never runs `gh`; only `--post` submits the issue through the GitHub CLI.
