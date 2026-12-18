# @reasoning-router/opencode

English | [简体中文](README_CN.md) | [日本語](README_JA.md) | [한국어](README_KO.md)

An [OpenCode](https://opencode.ai) V2 plugin that asks a classifier how much
reasoning each step needs, then applies that effort to the outgoing model
request without breaking the prompt cache. Every classifier in
[`@reasoning-router/classifiers`](../classifiers) is available.

> **Alpha.** OpenCode installs the plugin from npm by package name; list it
> under `plugins` as shown below.

Ported from
[`opencode-jev-router`](https://github.com/robertn702/opencode-jev-router).

## Requirements

- OpenCode V2 2.0.4 or newer (smoke-tested with 2.0.18).
- Whatever the chosen classifier needs (a key, or a server you run); see
  [classifiers](../classifiers/README.md).
- A Responses API endpoint serving GPT-6 Astra, Luna, or Sol, or an Anthropic
  Messages endpoint with the mid-conversation output-config beta.

## Usage

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [{ "package": "@reasoning-router/opencode", "options": {
    "classifier": { "provider": "jev", "apiKey": "{env:REASONING_ROUTER_CLASSIFIER_API_KEY}" },
    "wrap": { "openai": ["openai/gpt-6-astra"] },
    "decisionsLogPath": "/tmp/reasoning-decisions.jsonl"
  }}],
  "model": "reasoning-router/gpt-6-astra"
}
```

The plugin registers `reasoning-router/<model>` aliases only for the source
models listed in `wrap` (`openai` and/or `anthropic` arrays of
`provider/model` refs). Source models are left untouched. Each primary request
to an alias gets one classification; if the classifier fails, the request
continues at the fallback effort (`high` by default). With
`decisionsLogPath`, each routed request appends a metadata-only
`ReasoningDecision` event that records the deciding `classifier`.

## Profiles

To guide the classifier for one agent without changing the wrapped model or
other aliases, add a profile. A profile exposes a wrapped model under an extra
`reasoning-router/<name>` alias and appends its `instructions` to the
classifier's effort question:

```jsonc
{
  "plugins": [{ "package": "@reasoning-router/opencode", "options": {
    "classifier": { "provider": "jev", "apiKey": "{env:REASONING_ROUTER_CLASSIFIER_API_KEY}" },
    "wrap": { "anthropic": ["anthropic/claude-sonnet-5-5"] },
    "profiles": {
      "claude-sonnet-5-5-fullstack": {
        "model": "anthropic/claude-sonnet-5-5",
        "instructions": "Choose xhigh when the work is UI or front-end: React components, CSS, layout, screenshots or visual review. Otherwise use normal judgment."
      }
    }
  }}],
  "model": "reasoning-router/claude-sonnet-5-5-fullstack"
}
```

`profiles.<name>.model` must be one of the `wrap` refs. Profile names are
served under `reasoning-router/<name>`, so they cannot contain slashes or
whitespace or match a registered model ID. The profile only changes classifier
instructions; the upstream model and request are the same as the wrapped
model's. Each `ReasoningDecision` event records the profile name as `profile`
when a profile was used. A classifier that cannot accept instructions rejects
the profile option with a configuration error. With `fixedEffort`, no
classifier is called, so profile instructions have no effect.

## Custom model profiles

To wrap a model that is not in the built-in registry, add its source ref to `wrap` and declare its profile in `modelProfiles`:

```jsonc
{
  "plugins": [{ "package": "@reasoning-router/opencode", "options": {
    "wrap": { "anthropic": ["anthropic/claude-fable-5-2"] },
    "modelProfiles": {
      "claude-fable-5-2": {
        "provider": "anthropic",
        "name": "Claude Fable 5.2",
        "supportedEfforts": ["low", "medium", "high", "xhigh", "max"],
        "defaultBaseEffort": "high"
      }
    }
  }}],
  "model": "reasoning-router/claude-fable-5-2"
}
```

Each entry requires `provider`, `supportedEfforts`, and `defaultBaseEffort`; `name` is optional and defaults to the model ID. Configured IDs cannot contain slashes or whitespace and cannot collide with a built-in model ID. Every configured profile must support the selected `baseEffort`, `fixedEffort`, and `fallbackEffort`.

For OpenAI Decisions (public beta), replace the `classifier` block with:

```jsonc
"classifier": { "provider": "openai-decisions", "apiKey": "{env:REASONING_ROUTER_CLASSIFIER_API_KEY}" }
```

See [`examples/opencode.jsonc`](../../examples/opencode.jsonc) for a full
example.

## Options

| Option | Default | Purpose |
| --- | --- | --- |
| `classifier.provider` | `REASONING_ROUTER_CLASSIFIER` env, then `jev` | Classifier provider name, such as `jev` (see [classifiers](../classifiers/README.md)). |
| `classifier.apiKey` | `REASONING_ROUTER_CLASSIFIER_API_KEY` env | Classifier key, if the provider needs one (not needed when `fixedEffort` is set). |
| `classifier.baseUrl` | `REASONING_ROUTER_CLASSIFIER_BASE_URL` env, then the provider default | Classifier endpoint; defaults to the provider's. |
| `classifier.accountId` | `REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID` env | Account ID, for providers that take one. |
| `classifier.model` | `REASONING_ROUTER_CLASSIFIER_MODEL` env | Classifier model, for providers that take one. |
| `classifier.timeoutMs` | `4000` | Total classification budget, including retries. |
| `wrap` | none | Required nonempty object of `openai`/`anthropic` source refs. |
| `profiles` | none | Named aliases with classifier instructions (see [Profiles](#profiles)). |
| `modelProfiles` | none | Additional model IDs and effort profiles (see [Custom model profiles](#custom-model-profiles)). |
| `decisionsLogPath` | off | Absolute path for `ReasoningDecision` JSONL. |
| `baseEffort` | profile default | Request-level effort reported by responses. |
| `fixedEffort` | none | Skip the classifier and always use this effort. |
| `maxRetries` | `1` | Extra attempts after transient classifier errors. |
| `fallbackMode` | `fixed` | `fixed`, `previous`, or `error`. |
| `fallbackEffort` | `high` | Effort used when classification fails. |
| `maxRequestBytes` | `33554432` | Largest request body. |
| `maxInFlight` | `32` | Concurrent requests. |
| `upstreamHeaderTimeoutMs` | `10000` | Wait for endpoint response headers. |
| `upstreamIdleTimeoutMs` | `60000` | Longest gap between streamed chunks. |

Wire behavior, logging, and limits are documented in
[`docs/behavior.md`](../../docs/behavior.md) and
[`docs/classification-policy.md`](../../docs/classification-policy.md).

## License

[MIT](LICENSE)
