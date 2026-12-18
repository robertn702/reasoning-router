# reasoning-router

English | [简体中文](README_CN.md) | [日本語](README_JA.md) | [한국어](README_KO.md)

[![CI](https://github.com/robertn702/reasoning-router/actions/workflows/ci.yml/badge.svg)](https://github.com/robertn702/reasoning-router/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40reasoning-router%2Fproxy?label=%40reasoning-router%2Fproxy)](https://www.npmjs.com/package/@reasoning-router/proxy)
[![MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Keep the quality. Spend less reasoning.** `reasoning-router` asks a
classifier how much reasoning each step of a coding session needs, so one
strong model handles quick edits and hard debugging without you switching
effort levels by hand. It works in OpenCode, Pi, Codex CLI, and any client
that can talk to a local proxy, with the classifier you choose.

The **generation model** writes the answer. The **decision model** picks the
effort. With [Vercel AI Gateway or OpenRouter](#classifiers), you can try a
new compatible decision model by changing its ID without upgrading the router.

![Illustrative effort routing: a classifier lowers effort for a rename and keeps it high for debugging a race condition.](assets/readme.gif)

In our SWE-bench Verified runs on GPT-6 Astra, Jev-routed effort solved every
task that fixed `high` effort solved, and how much it saved depended on how
hard the task was. On a short Flask fix, Jev used **52% fewer output tokens**
(including reasoning) and finished in about half the time. On harder Django and
pytest issues, output fell by only 5–7% and time changed by less than 10%.
These are a few selected tasks, so treat them as examples, not an expected
saving. [See the evaluation](eval/results/router-consolidated-2026-09-25.md).

> **Status: alpha.** Install the packages below from npm as described in each
> package README.

## Quick start

Pick your harness. Each example uses Jev with a
[TypeSafe](https://typesafe.ai/) key; see [Classifiers](#classifiers) for the
others.

**OpenCode** — add the plugin to `opencode.json`
([full guide](packages/opencode)):

```jsonc
{
  "plugins": [{ "package": "@reasoning-router/opencode", "options": {
    "classifier": { "provider": "jev", "apiKey": "{env:REASONING_ROUTER_CLASSIFIER_API_KEY}" },
    "wrap": { "openai": ["openai/gpt-6-astra"] }
  }}],
  "model": "reasoning-router/gpt-6-astra"
}
```

**Pi** — Claude models only ([full guide](packages/pi)):

```bash
export REASONING_ROUTER_CLASSIFIER_API_KEY=<typesafe-key>
pi install npm:@reasoning-router/pi
pi --model reasoning-router/claude-opus-5-5
```

**Codex CLI or any Responses/Messages client** — run the local proxy and point
the client at `http://127.0.0.1:4320/v1` ([full guide](packages/proxy)):

```bash
REASONING_ROUTER_CLASSIFIER_API_KEY=<typesafe-key> \
REASONING_ROUTER_UPSTREAM_BASE_URL=https://api.openai.com/v1 \
REASONING_ROUTER_UPSTREAM_AUTH=bearer \
REASONING_ROUTER_UPSTREAM_API_KEY=<openai-key> \
npx @reasoning-router/proxy
```

For Codex, add a profile at `~/.codex/reasoning-router.config.toml` that keeps the
model and swaps only the provider, then run `codex -p reasoning-router` (Codex 0.161.0
or later), adding `-m gpt-6-sol` or another model to override the default. Plain `codex` is unchanged. The classifier picks the effort, so
Codex's own effort setting is ignored. To use a ChatGPT subscription instead
of an API key, chain the proxy to CLIProxyAPI
([guide](packages/proxy#chatgpt-subscription-through-cliproxyapi)):

```toml
model = "gpt-6-astra"
model_provider = "reasoning-router"

[model_providers.reasoning-router]
name = "reasoning-router"
base_url = "http://127.0.0.1:4320/v1"
wire_api = "responses"
```

If the classifier is slow or unavailable, the request still runs, at the
fallback effort (`high` by default).

## How it works

```text
Step → router → bounded summary → classifier → effort
       router → unchanged prefix + effort update → generation model
```

For each primary request, the router:

1. Sends a bounded summary of the recent conversation to the classifier, which
   picks a reasoning effort (for example `low` for a rename, `high` for a
   failing test).
2. Adds that effort to the request as an OpenAI `configuration_update` item or
   an Anthropic effort-only system message. Earlier updates stay in place, so
   the prompt prefix stays cacheable.
3. Sends the request to your model endpoint and streams the response back
   unchanged.

## What is sent where

- **To the classifier:** bounded excerpts of recent user and assistant text, up
  to 8 recent tool results (with tool names and error flags), a short failure
  summary, and the model ID. Hosted-tool and computer-use payloads are not
  sent. Laya, Kev, CLM, and SGLang run on your own server.
- **To your endpoint:** the full request, with the effort update added.
- **Logged:** metadata only (IDs, model, effort, latency, token counts), and
  only to the proxy's stdout or a decision log you enable. Prompts, tool
  output, credentials, and raw errors are never logged.

See [docs/behavior.md](docs/behavior.md) for the details.

## Why

A single model at low effort and at max effort can differ as much as separate
model tiers do, in both capability and price.

You could route easy steps of a coding session to a cheaper model, but
switching models invalidates the prompt cache. On a long session, rebuilding
that context can cost more than the cheaper model saves.

Models that let you change reasoning effort mid-conversation keep the cache,
so a session can stay on one strong model. It can use low effort for simple
edits and tool calls and save high or max for architecture and hard debugging.
`reasoning-router` picks the effort for each step.

## Alpha limitations

- **Tested with:** Node.js 24.x, OpenCode V2 2.0.18, Pi 1.0.4, and Codex CLI
  0.159.0 and 0.161.0 (through the proxy). Other versions may work but are untested.
- **Models:** OpenCode and the proxy accept custom profiles. Pi routes only
  the [built-in Claude models it supports](#supported-models).
- **Classifiers:** the router asks the configured classifier and applies its
  answer; it makes no claim about how well any classifier picks effort for
  your workload.
- **Proxy:** for trusted local use only; see its
  [trust model](packages/proxy/README.md#trust-model).

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Intent

`reasoning-router` asks a classifier how much reasoning each step of an agent
session needs, then applies that effort to the outgoing model request without
breaking the prompt cache.

- **Any classifier.** [Jev](https://typesafe.ai/) is one of several decision
  models that can classify how much reasoning a step needs, and more are being
  released. Which classifier to use is configuration, not a dependency:
  `reasoning-router` must not depend on Jev or any single provider.
- **Any harness.** The same routing runs inside OpenCode, Pi, or any client
  that can talk to the standalone proxy.

The packages are:

- [`@reasoning-router/core`](packages/core): the shared, harness- and
  classifier-independent router.
- [`@reasoning-router/opencode`](packages/opencode): the OpenCode V2 plugin.
- [`@reasoning-router/classifiers`](packages/classifiers/README.md): decision
  model providers selected with `classifier.provider`.
- [`@reasoning-router/pi`](packages/pi): the Pi extension (Claude models
  only, for now).
- [`@reasoning-router/proxy`](packages/proxy): the standalone
  Responses/Messages proxy (command `reasoning-router`).

See [docs/architecture.md](docs/architecture.md) for the problem statement,
the package plan, and the open questions, and
[docs/behavior.md](docs/behavior.md) for the router's wire behavior.

## Classifiers

Choose where to send the conversation summary. Jev is the default. See the
[provider settings](packages/classifiers/README.md) for credentials,
endpoints and limits.

| Connection | `classifier.provider` | Model selection |
| --- | --- | --- |
| Gateway | `vercel`, `openrouter` | A compatible decision model ID that supports `choice` |
| TypeSafe or Vercel | `jev` | `jev-latest` by default on TypeSafe, or pin a version such as `jev-1.16.0` |
| Provider presets | `clef`, `openai-decisions`, `microsoft-decision`, `liquid` | See each provider’s model or deployment settings |
| Self-hosted | `laya`, `kev`, `clm`, `sglang` | Run your own server and choose a checkpoint there |

Set these [environment variables](docs/environment.md) before starting the
proxy, Pi or OpenCode. If you used the OpenCode quick start, remove its
`classifier` block from `opencode.json` first. Otherwise the explicit
`classifier.provider` setting (`jev`) overrides `REASONING_ROUTER_CLASSIFIER`.

Both gateways reject `classifier.baseUrl`. Remove it from your config and
delete `REASONING_ROUTER_CLASSIFIER_BASE_URL` from the proxy’s `.env` file
if present. Clear it from the shell too:

```bash
unset REASONING_ROUTER_CLASSIFIER_BASE_URL
export REASONING_ROUTER_CLASSIFIER=vercel
export REASONING_ROUTER_CLASSIFIER_API_KEY="$AI_GATEWAY_API_KEY"
export REASONING_ROUTER_CLASSIFIER_MODEL=google/gemini-decision-2
```

<a id="gemini-decision-1"></a>
For OpenRouter, use `openrouter`, an OpenRouter key and a model ID such as
`~typesafe/jev-latest`. The gateway
checks the ID on the first request. See
[failure behavior](packages/classifiers/README.md#hosted-decision-models) and
[migration from `gemini-decision`](packages/classifiers/README.md#gemini-decision-1).

<a id="supported-models"></a>

## Built-in generation models

The router checks generation model IDs locally. To use a compatible model
outside this table, add a profile in [OpenCode](packages/opencode/README.md)
(`modelProfiles`) or the [proxy](packages/proxy/README.md)
(`REASONING_ROUTER_MODEL_PROFILES`). Your upstream account must have access
to the model.

| Model | ID | API | Efforts | Base effort | Pi |
| --- | --- | --- | --- | --- | --- |
| GPT-6 Astra | `gpt-6-astra` | Responses | low–max | medium | No |
| GPT-6 Luna | `gpt-6-luna` | Responses | none–max | medium | No |
| GPT-6 Sol | `gpt-6-sol` | Responses | none–max | medium | No |
| GPT-6.1 Sol | `gpt-6.1-sol` | Responses | low–max | medium | No |
| GPT-6.2 Sol | `gpt-6.2-sol` | Responses | low–max | medium | No |
| GPT-6.3 Astra | `gpt-6.3-astra` | Responses | low–max | medium | No |
| Claude Fable 5.1 | `claude-fable-5-1` | Messages | low–max | high | Yes |
| Claude Mythos 5.1 | `claude-mythos-5-1` | Messages | low–max | high | No (Pi 1.0.4) |
| Claude Opus 5.5 | `claude-opus-5-5` | Messages | low–max | medium | Yes |
| Claude Opus 5 | `claude-opus-5` | Messages | low–max | high | Yes |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | Messages | low–max | medium | Yes |

Efforts run in the order none, low, medium, high, xhigh, max. Base effort is
the model's default request-level effort, which `REASONING_ROUTER_BASE_EFFORT`
overrides. When classification fails, the router uses the fallback effort,
`high` by default for every model; set it with
`REASONING_ROUTER_FALLBACK_EFFORT` or the plugin's `fallbackEffort` option.
See [docs/behavior.md](docs/behavior.md) and
[docs/classification-policy.md](docs/classification-policy.md). The registry
lives in
[`packages/core/src/models.ts`](packages/core/src/models.ts).

## Development

Requires Node.js 24.x.

```bash
npm ci
npm run check   # typecheck + lint + test
```

See [AGENTS.md](AGENTS.md) for the full command list and repo conventions.

Reversible design and tooling decisions are recorded in
[docs/architecture.md](docs/architecture.md#decisions).

## License

[MIT](LICENSE)
