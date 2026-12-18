import { afterEach, describe, expect, it, vi } from "vitest";

import { loadConfig } from "../src/config.js";
import reasoningRouter from "../src/extension.js";
import { toEffort, toThinkingLevel } from "../src/messages.js";

describe("loadConfig", () => {
  it("uses the proxy's defaults", () => {
    expect(loadConfig({})).toEqual({
      maxRetries: 1,
      fallbackMode: "fixed",
      fallbackEffort: "high",
      baseEffort: undefined,
      decisionsLogPath: undefined,
      classifier: {
        provider: "jev",
        apiKey: undefined,
        baseUrl: undefined,
        accountId: undefined,
        model: undefined,
        timeoutMs: 4000,
      },
    });
  });

  it("reads the proxy's variables", () => {
    expect(
      loadConfig({
        REASONING_ROUTER_CLASSIFIER: "clef",
        REASONING_ROUTER_CLASSIFIER_API_KEY: "key",
        REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID: "account",
        REASONING_ROUTER_CLASSIFIER_MODEL: "clef-flash",
        REASONING_ROUTER_CLASSIFICATION_TIMEOUT_MS: "1500",
        REASONING_ROUTER_MAX_RETRIES: "2",
        REASONING_ROUTER_FALLBACK_MODE: "previous",
        REASONING_ROUTER_FALLBACK_EFFORT: "medium",
        REASONING_ROUTER_BASE_EFFORT: "low",
        REASONING_ROUTER_DECISIONS_LOG_PATH: "/tmp/decisions.jsonl",
      }),
    ).toEqual({
      maxRetries: 2,
      fallbackMode: "previous",
      fallbackEffort: "medium",
      baseEffort: "low",
      decisionsLogPath: "/tmp/decisions.jsonl",
      classifier: {
        provider: "clef",
        apiKey: "key",
        baseUrl: undefined,
        accountId: "account",
        model: "clef-flash",
        timeoutMs: 1500,
      },
    });
  });

  it("reports every invalid variable at once", () => {
    expect(() =>
      loadConfig({
        REASONING_ROUTER_FALLBACK_MODE: "sometimes",
        REASONING_ROUTER_CLASSIFICATION_TIMEOUT_MS: "0",
        REASONING_ROUTER_DECISIONS_LOG_PATH: "relative.jsonl",
      }),
    ).toThrow(
      [
        "fallbackMode must be fixed, previous, or error",
        "REASONING_ROUTER_DECISIONS_LOG_PATH must be an absolute path",
        "REASONING_ROUTER_CLASSIFICATION_TIMEOUT_MS must be a positive integer",
      ].join("\n"),
    );
    expect(() => loadConfig({ TYPESAFE_API_KEY: "key" })).toThrow(
      "TYPESAFE_API_KEY is unsupported",
    );
  });
});

describe("extension", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  /** Loads the extension into a fake Pi and routes one request through the first virtual model. */
  async function routeFirst() {
    const definitions: any[] = [];
    const pi: any = {
      registerVirtualModel: (definition: any) => definitions.push(definition),
      on: () => () => {},
    };
    reasoningRouter(pi);
    expect(definitions.length).toBeGreaterThan(0);
    const [definition] = definitions;
    return definition.route(
      {
        model: { provider: definition.provider, id: definition.id },
        thinkingLevel: "off",
        reason: "user",
        messages: [],
      },
      {
        modelRegistry: {
          find: (provider: string, id: string) => ({
            provider,
            id,
            api: "anthropic-messages",
            compat: { supportsMidConvoEffort: true },
          }),
        },
        sessionManager: { getSessionId: () => "session-1" },
      },
    );
  }

  it("loads without the classifier configured and fails the route instead", async () => {
    vi.stubEnv("REASONING_ROUTER_CLASSIFIER_API_KEY", undefined);
    vi.stubEnv("TYPESAFE_API_KEY", undefined);
    await expect(routeFirst()).rejects.toThrow(
      "reasoning-router invalid_config: classifier.apiKey is required for Jev classification",
    );
  });

  it.each([
    ["vercel", "https://ai-gateway.vercel.sh/typesafe/v1/systemone"],
    ["openrouter", "https://openrouter.ai/api/v1/decisions"],
  ])(
    "routes through %s with a model ID the router has never seen",
    async (provider, url) => {
      const fetcher = vi.fn<typeof fetch>(
        async () =>
          new Response(
            JSON.stringify({ answers: { effort: { choice: "medium" } } }),
          ),
      );
      vi.stubGlobal("fetch", fetcher);
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER_BASE_URL", undefined);
      vi.stubEnv("TYPESAFE_API_KEY", undefined);
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER", provider);
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER_API_KEY", "gateway-key");
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER_MODEL", "future/decision-99");
      expect(await routeFirst()).toMatchObject({
        thinkingLevel: "medium",
        state: { effort: "medium" },
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
      const [requested, init] = fetcher.mock.calls[0]!;
      expect(requested).toBe(url);
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer gateway-key",
      );
      expect(JSON.parse(String(init?.body)).model).toBe("future/decision-99");
    },
  );

  it("loads with a legacy variable set and fails the route instead", async () => {
    vi.stubEnv("REASONING_ROUTER_CLASSIFIER_API_KEY", "key");
    vi.stubEnv("TYPESAFE_API_KEY", "old");
    await expect(routeFirst()).rejects.toThrow(
      "reasoning-router invalid_config: TYPESAFE_API_KEY is unsupported",
    );
  });
});

describe("effort mapping", () => {
  it("maps none to off and back, and has no core effort for minimal", () => {
    expect(toThinkingLevel("none")).toBe("off");
    expect(toThinkingLevel("xhigh")).toBe("xhigh");
    expect(toEffort("off")).toBe("none");
    expect(toEffort("max")).toBe("max");
    expect(toEffort("minimal")).toBeUndefined();
    expect(toEffort(undefined)).toBeUndefined();
  });
});
