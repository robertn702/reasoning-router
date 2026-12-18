import {
  classifierProviders,
  loadClassifierConfig,
  resolveJevConnection,
} from "@reasoning-router/classifiers";
import { createConfiguredSelector, findModel } from "@reasoning-router/core";
import { afterEach, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";

afterEach(() => vi.unstubAllGlobals());

const loadJevConnection = (env: Record<string, string | undefined>) =>
  resolveJevConnection(loadClassifierConfig(env));

it("requires the Jev credential names and ignores old router settings", () => {
  expect(() => loadJevConnection({ JEV_ROUTER_API_KEY: "old" })).toThrow(
    "REASONING_ROUTER_CLASSIFIER_API_KEY",
  );
  expect(() =>
    loadJevConnection({
      REASONING_ROUTER_CLASSIFIER_API_KEY: "key",
      JEV_ROUTER_BASE_URL: "https://api.typesafe.ai",
    }),
  ).toThrow("REASONING_ROUTER_CLASSIFIER_BASE_URL");
  expect(
    loadConfig({
      REASONING_ROUTER_UPSTREAM_BASE_URL: "http://127.0.0.1:8080/v1",
      JEV_PROXY_PORT: "9999",
      BASE_EFFORT: "high",
    }),
  ).toMatchObject({ port: 4320, baseEffort: undefined });
});
it("keeps credential and endpoint selection explicit", () => {
  expect(
    loadJevConnection({ REASONING_ROUTER_CLASSIFIER_API_KEY: "key" }).baseURL,
  ).toBe("https://api.typesafe.ai");
  expect(
    loadJevConnection({
      REASONING_ROUTER_CLASSIFIER_API_KEY: "gateway",
      REASONING_ROUTER_CLASSIFIER_BASE_URL:
        "https://ai-gateway.vercel.sh/typesafe",
    }).model,
  ).toBe("typesafe-ai/jev");
  expect(
    loadConfig({
      REASONING_ROUTER_UPSTREAM_BASE_URL: "http://127.0.0.1:8080/v1",
      REASONING_ROUTER_PORT: "4321",
      REASONING_ROUTER_CLASSIFICATION_TIMEOUT_MS: "10000",
    }),
  ).toMatchObject({ port: 4321, classifierTimeoutMs: 10000 });
});

it.each([
  ["vercel", "https://ai-gateway.vercel.sh/typesafe/v1/systemone"],
  ["openrouter", "https://openrouter.ai/api/v1/decisions"],
])(
  "selects %s with a model ID the router has never seen",
  async (provider, url) => {
    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({ answers: { effort: { choice: "high" } } }),
        ),
    );
    vi.stubGlobal("fetch", fetcher);
    const select = createConfiguredSelector(
      loadClassifierConfig({
        REASONING_ROUTER_CLASSIFIER: provider,
        REASONING_ROUTER_CLASSIFIER_API_KEY: "gateway-key",
        REASONING_ROUTER_CLASSIFIER_MODEL: "future/decision-99",
      }),
      classifierProviders,
      { maxRetries: 0, fallbackEffort: "medium" },
    );
    expect(
      await select({
        model: findModel("gpt-6-astra")!,
        body: {
          model: "gpt-6-astra",
          input: [{ role: "user", content: "hi" }],
        },
        signal: new AbortController().signal,
      }),
    ).toMatchObject({
      effort: "high",
      classifier: provider,
      classifierModel: "future/decision-99",
      fallback: null,
    });
    const [requested, init] = fetcher.mock.calls[0]!;
    expect(requested).toBe(url);
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer gateway-key",
    );
    expect(JSON.parse(String(init?.body)).model).toBe("future/decision-99");
  },
);
