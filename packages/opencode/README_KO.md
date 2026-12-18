# @reasoning-router/opencode

[English](README.md) | [简体中文](README_CN.md) | [日本語](README_JA.md) | 한국어

각 단계에 얼마나 많은 추론이 필요한지 분류기에 물어본 뒤, 프롬프트 캐시를 깨뜨리지 않고 그 추론 수준을 나가는 모델 요청에 적용하는 [OpenCode](https://opencode.ai) V2 플러그인입니다. [`@reasoning-router/classifiers`](../classifiers/README_KO.md)의 모든 분류기를 사용할 수 있습니다.

> **Alpha.** OpenCode는 패키지 이름으로 npm에서 플러그인을 설치합니다. 아래와 같이 `plugins`에 나열하세요.

[`opencode-jev-router`](https://github.com/robertn702/opencode-jev-router)에서 포팅했습니다.

## 요구 사항

- OpenCode V2 2.0.4 이상(2.0.18에서 스모크 테스트 완료).
- 선택한 분류기가 필요로 하는 것(키 또는 직접 실행하는 서버). [분류기](../classifiers/README_KO.md)를 참조하세요.
- GPT-6 Astra, Luna 또는 Sol을 제공하는 Responses API 엔드포인트, 또는 대화 중 output-config 베타를 지원하는 Anthropic Messages 엔드포인트.

## 사용법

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

플러그인은 `wrap`에 나열된 소스 모델(`provider/model` 참조로 이루어진 `openai` 및/또는 `anthropic` 배열)에 대해서만 `reasoning-router/<model>` 별칭을 등록합니다. 소스 모델 자체는 건드리지 않습니다. 별칭으로 가는 각 기본(primary) 요청은 한 번 분류되며, 분류기가 실패하면 요청은 폴백 추론 수준(기본값 `high`)으로 계속됩니다. `decisionsLogPath`를 지정하면, 라우팅된 각 요청이 결정을 내린 `classifier`를 기록하는, 메타데이터만 담은 `ReasoningDecision` 이벤트를 추가합니다.

<a id="profiles"></a>
## 프로필

에이전트별로 분류기에 지침을 주되 래핑된 모델이나 다른 별칭은 바꾸지 않으려면 프로필을 추가하세요. 프로필은 래핑된 모델을 추가 `reasoning-router/<name>` 별칭으로 노출하고, `instructions`를 분류기의 추론 수준 질문 뒤에 추가합니다:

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

`profiles.<name>.model`은 `wrap` 참조 중 하나여야 합니다. 프로필 이름은 `reasoning-router/<name>`으로 제공되므로 슬래시나 공백을 포함할 수 없고 등록된 모델 ID와 같을 수 없습니다. 프로필은 분류기 지침만 바꿉니다. 업스트림 모델과 요청은 래핑된 모델과 같습니다. 프로필을 사용하면 각 `ReasoningDecision` 이벤트가 프로필 이름을 `profile`로 기록합니다. 지침을 받을 수 없는 분류기는 설정 오류로 프로필 옵션을 거부합니다. `fixedEffort`를 사용하면 분류기를 호출하지 않으므로 프로필 지침은 적용되지 않습니다.

<a id="custom-model-profiles"></a>
## 사용자 지정 모델 프로필

내장 레지스트리에 없는 모델을 래핑하려면 소스 참조를 `wrap`에 추가하고 `modelProfiles`에 프로필을 선언하세요:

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

각 항목에는 `provider`, `supportedEfforts`, `defaultBaseEffort`가 필요합니다. `name`은 선택 사항이며 기본값은 모델 ID입니다. 설정한 ID는 슬래시나 공백을 포함할 수 없으며 내장 모델 ID와 충돌할 수 없습니다. 설정한 모든 프로필은 선택한 `baseEffort`, `fixedEffort`, `fallbackEffort`를 지원해야 합니다.

OpenAI Decisions(공개 베타)를 사용하려면 `classifier` 블록을 다음으로 바꾸세요.

```jsonc
"classifier": { "provider": "openai-decisions", "apiKey": "{env:REASONING_ROUTER_CLASSIFIER_API_KEY}" }
```

전체 예시는 [`examples/opencode.jsonc`](../../examples/opencode.jsonc)를 참조하세요.

## 옵션

| 옵션 | 기본값 | 용도 |
| --- | --- | --- |
| `classifier.provider` | `REASONING_ROUTER_CLASSIFIER` 환경 변수, 없으면 `jev` | 분류기 제공자 이름. 예: `jev`([분류기](../classifiers/README_KO.md) 참조). |
| `classifier.apiKey` | `REASONING_ROUTER_CLASSIFIER_API_KEY` 환경 변수 | 분류기 키(제공자가 필요로 하는 경우. `fixedEffort`를 설정하면 필요 없음). |
| `classifier.baseUrl` | `REASONING_ROUTER_CLASSIFIER_BASE_URL` 환경 변수, 없으면 제공자 기본값 | 분류기 엔드포인트. 기본값은 제공자의 기본값. |
| `classifier.accountId` | `REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID` 환경 변수 | 계정 ID. 필요로 하는 제공자용. |
| `classifier.model` | `REASONING_ROUTER_CLASSIFIER_MODEL` 환경 변수 | 분류기 모델. 필요로 하는 제공자용. |
| `classifier.timeoutMs` | `4000` | 재시도를 포함한 전체 분류 시간 예산. |
| `wrap` | 없음 | `openai`/`anthropic` 소스 참조로 이루어진, 비어 있지 않은 필수 객체. |
| `profiles` | 없음 | 분류기 지침이 있는 이름 지정 별칭([프로필](#profiles) 참조). |
| `modelProfiles` | 없음 | 추가 모델 ID와 추론 수준 프로필([사용자 지정 모델 프로필](#custom-model-profiles) 참조). |
| `decisionsLogPath` | 꺼짐 | `ReasoningDecision` JSONL의 절대 경로. |
| `baseEffort` | 프로필 기본값 | 응답이 보고하는 요청 단위 추론 수준. |
| `fixedEffort` | 없음 | 분류기를 건너뛰고 항상 이 추론 수준을 사용. |
| `maxRetries` | `1` | 일시적인 분류기 오류 후의 추가 시도 횟수. |
| `fallbackMode` | `fixed` | `fixed`, `previous` 또는 `error`. |
| `fallbackEffort` | `high` | 분류에 실패했을 때 사용하는 추론 수준. |
| `maxRequestBytes` | `33554432` | 요청 본문의 최대 크기. |
| `maxInFlight` | `32` | 동시 요청 수. |
| `upstreamHeaderTimeoutMs` | `10000` | 엔드포인트 응답 헤더를 기다리는 시간. |
| `upstreamIdleTimeoutMs` | `60000` | 스트리밍 청크 사이의 최대 간격. |

와이어 동작, 로깅, 제한 사항은 [`docs/behavior.md`](../../docs/behavior.md)와 [`docs/classification-policy.md`](../../docs/classification-policy.md)에 문서화되어 있습니다.

## 라이선스

[MIT](LICENSE)
