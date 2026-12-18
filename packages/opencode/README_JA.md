# @reasoning-router/opencode

[English](README.md) | [简体中文](README_CN.md) | 日本語 | [한국어](README_KO.md)

各ステップにどれだけの推論が必要かを分類器に尋ね、その推論強度を、プロンプトキャッシュを壊すことなく送信するモデルリクエストに適用する [OpenCode](https://opencode.ai) V2 プラグインです。[`@reasoning-router/classifiers`](../classifiers/README_JA.md) のすべての分類器を利用できます。

> **Alpha。** OpenCode はパッケージ名を指定して npm からプラグインをインストールします。以下に示すように `plugins` に記載してください。

[`opencode-jev-router`](https://github.com/robertn702/opencode-jev-router) から移植されています。

## 要件

- OpenCode V2 2.0.4 以降（2.0.18 でスモークテスト済み）。
- 選択した分類器が必要とするもの（キー、または自分で動かすサーバー）。[分類器](../classifiers/README_JA.md)を参照してください。
- GPT-6 Astra、Luna、Sol を提供する Responses API エンドポイント、または会話途中の output-config ベータに対応した Anthropic Messages エンドポイント。

## 使い方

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

プラグインは、`wrap` に列挙したソースモデル（`provider/model` 形式の参照を並べた `openai` および/または `anthropic` 配列）に対してのみ、`reasoning-router/<model>` エイリアスを登録します。ソースモデル自体には手を加えません。エイリアスへのプライマリリクエストごとに分類が 1 回行われ、分類器が失敗した場合は、フォールバックの推論強度（デフォルトは `high`）でリクエストが続行されます。`decisionsLogPath` を設定すると、ルーティングされた各リクエストについて、判断を下した `classifier` を記録するメタデータのみの `ReasoningDecision` イベントが追記されます。

<a id="profiles"></a>
## プロファイル

エージェントごとに分類器へ指示を出したい場合、ラップしたモデルや他のエイリアスを変更せずにプロファイルを追加できます。プロファイルはラップしたモデルを追加の `reasoning-router/<name>` エイリアスとして公開し、`instructions` を分類器の推論強度の質問に追記します:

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

`profiles.<name>.model` は `wrap` のいずれかの参照である必要があります。プロファイル名は `reasoning-router/<name>` として提供されるため、スラッシュや空白を含められず、登録済みモデル ID と一致できません。プロファイルは分類器への指示だけを変更します。上流のモデルとリクエストはラップしたモデルと同じです。プロファイルを使用した場合、各 `ReasoningDecision` イベントはプロファイル名を `profile` として記録します。指示を受け付けられない分類器では、設定エラーでプロファイルオプションを拒否します。`fixedEffort` を使用すると分類器は呼ばれないため、プロファイルの指示は効果を持ちません。

<a id="custom-model-profiles"></a>
## カスタムモデルプロファイル

組み込みレジストリにないモデルをラップするには、ソース参照を `wrap` に追加し、`modelProfiles` にプロファイルを宣言します:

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

各エントリには `provider`、`supportedEfforts`、`defaultBaseEffort` が必要です。`name` は省略可能で、デフォルトはモデル ID です。設定する ID はスラッシュや空白を含められず、組み込みモデル ID と衝突できません。設定した各プロファイルは、選択された `baseEffort`、`fixedEffort`、`fallbackEffort` をサポートする必要があります。

OpenAI Decisions（パブリックベータ）を使う場合は、`classifier` ブロックを次のように置き換えます。

```jsonc
"classifier": { "provider": "openai-decisions", "apiKey": "{env:REASONING_ROUTER_CLASSIFIER_API_KEY}" }
```

完全な例は [`examples/opencode.jsonc`](../../examples/opencode.jsonc) を参照してください。

## オプション

| オプション | デフォルト | 用途 |
| --- | --- | --- |
| `classifier.provider` | `REASONING_ROUTER_CLASSIFIER` 環境変数、なければ `jev` | 分類器プロバイダー名。例: `jev`（[分類器](../classifiers/README_JA.md)を参照）。 |
| `classifier.apiKey` | `REASONING_ROUTER_CLASSIFIER_API_KEY` 環境変数 | 分類器のキー（プロバイダーが必要とする場合。`fixedEffort` を設定していれば不要）。 |
| `classifier.baseUrl` | `REASONING_ROUTER_CLASSIFIER_BASE_URL` 環境変数、なければプロバイダーのデフォルト | 分類器のエンドポイント。デフォルトはプロバイダーのデフォルト。 |
| `classifier.accountId` | `REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID` 環境変数 | アカウント ID。必要とするプロバイダー向け。 |
| `classifier.model` | `REASONING_ROUTER_CLASSIFIER_MODEL` 環境変数 | 分類器のモデル。必要とするプロバイダー向け。 |
| `classifier.timeoutMs` | `4000` | リトライを含む、分類全体の時間予算。 |
| `wrap` | なし | `openai`/`anthropic` のソース参照を持つ、空でないオブジェクト。必須。 |
| `profiles` | なし | 分類器への指示を持つ名前付きエイリアス（[プロファイル](#profiles)を参照）。 |
| `modelProfiles` | なし | 追加のモデル ID と推論強度プロファイル（[カスタムモデルプロファイル](#custom-model-profiles)を参照）。 |
| `decisionsLogPath` | オフ | `ReasoningDecision` の JSONL を書き出す絶対パス。 |
| `baseEffort` | プロファイルのデフォルト | レスポンスで報告される、リクエストレベルの推論強度。 |
| `fixedEffort` | なし | 分類器をスキップし、常にこの推論強度を使用します。 |
| `maxRetries` | `1` | 一時的な分類器エラーの後の追加試行回数。 |
| `fallbackMode` | `fixed` | `fixed`、`previous`、または `error`。 |
| `fallbackEffort` | `high` | 分類に失敗したときに使用する推論強度。 |
| `maxRequestBytes` | `33554432` | リクエストボディの最大サイズ。 |
| `maxInFlight` | `32` | 同時リクエスト数。 |
| `upstreamHeaderTimeoutMs` | `10000` | エンドポイントのレスポンスヘッダーを待つ時間。 |
| `upstreamIdleTimeoutMs` | `60000` | ストリーミングされるチャンク間の最大の間隔。 |

ワイヤー上の挙動、ログ記録、制限については、[`docs/behavior.md`](../../docs/behavior.md) と [`docs/classification-policy.md`](../../docs/classification-policy.md) に記載されています。

## ライセンス

[MIT](LICENSE)
