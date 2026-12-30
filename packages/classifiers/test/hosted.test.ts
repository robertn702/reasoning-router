import {
  ClassificationCancelledError,
  createClassifierSelector,
  createConfiguredSelector,
  findModel,
} from "@reasoning-router/core";
import { describe, expect, it } from "vitest";
import {
  classifierProviders,
  createOpenRouterTransport,
  createVercelTransport,
  type Fetch,
  loadClassifierConfig,
  resolveOpenRouterConnection,
  resolveVercelConnection,
} from "../src/index.js";

const target = findModel("gpt-6-astra")!;
const args = (signal = new AbortController().signal) => ({
  model: target,
  body: {
    model: target.id,
    input: [{ role: "user", content: "fix the flaky test" }],
  },
  instructions: "Prefer high for debugging.",
  signal,
});

const answer = (choice: unknown) =>
  Response.json({
    model: "resolved-build",
    answers: { effort: { type: "choice", choice } },
  });

describe.each([
  {
    provider: "vercel",
    url: "https://ai-gateway.vercel.sh/typesafe/v1/systemone",
    model: "future/decision-99",
    resolve: resolveVercelConnection,
    transport: createVercelTransport,
  },
  {
    provider: "vercel",
    url: "https://ai-gateway.vercel.sh/typesafe/v1/systemone",
    model: "google/gemini-decision-2",
    resolve: resolveVercelConnection,
    transport: createVercelTransport,
  },
  {
    provider: "openrouter",
    url: "https://openrouter.ai/api/v1/decisions",
    model: "~future/decision-latest:free",
    resolve: resolveOpenRouterConnection,
    transport: createOpenRouterTransport,
  },
])("$provider ($model)", ({ provider, url, model, resolve, transport }) => {
  const config = { provider, apiKey: "gateway-secret", model };
  const select = (fetch: Fetch, timeoutMs = 1000) =>
    createClassifierSelector({
      classifier: transport({ ...resolve(config), fetch }),
      timeoutMs,
      maxRetries: 1,
      fallbackEffort: "medium",
      requiresInstructions: true,
    });

  it("accepts the configured model and posts just the bounded state and effort question", async () => {
    expect(() =>
      createConfiguredSelector(config, classifierProviders, {}),
    ).not.toThrow();
    expect(
      resolve({ apiKey: " gateway-secret ", model: ` ${model} ` }),
    ).toEqual({
      apiKey: config.apiKey,
      model,
    });
    const sent: Parameters<Fetch>[] = [];
    const result = await select(async (...request) => {
      sent.push(request);
      return answer("low");
    })(args());

    expect(result).toMatchObject({
      effort: "low",
      classifier: provider,
      classifierModel: model,
      fallback: null,
    });
    expect(sent).toHaveLength(1);
    const [destination, init] = sent[0]!;
    expect(destination).toBe(url);
    expect(init).toMatchObject({ method: "POST", redirect: "error" });
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer gateway-secret");
    expect(headers.get("content-type")).toBe("application/json");
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      model,
      state: expect.objectContaining({
        model: target.id,
        recent_user_text: expect.stringContaining("fix the flaky test"),
      }),
      questions: {
        effort: {
          type: "choice",
          instructions:
            "Select the reasoning effort for the next model call.\n\nPrefer high for debugging.",
          criteria: expect.any(Object),
        },
      },
    });
    expect(Object.keys(body.questions.effort.criteria)).toEqual(
      target.supportedEfforts,
    );
  });

  it.each([
    [{ apiKey: undefined }, /apiKey is required/],
    [{ apiKey: " " }, /apiKey is required/],
    [{ model: undefined }, /model is required/],
    [{ model: " " }, /model is required/],
    [{ model: 42 }, /model is required/],
    [{ baseUrl: "https://other.example/?secret" }, /baseUrl/],
  ])("rejects %o before sending anything", (overrides, message) => {
    const configure = () =>
      createConfiguredSelector(
        { ...config, ...overrides },
        classifierProviders,
        {},
      );
    expect(configure).toThrow(message);
    expect(configure).not.toThrow(/secret/);
  });

  it("rejects a Jev base URL left in the environment", () => {
    const settings = loadClassifierConfig({
      REASONING_ROUTER_CLASSIFIER: provider,
      REASONING_ROUTER_CLASSIFIER_API_KEY: config.apiKey,
      REASONING_ROUTER_CLASSIFIER_MODEL: model,
      REASONING_ROUTER_CLASSIFIER_BASE_URL:
        "https://ai-gateway.vercel.sh/typesafe",
    });
    expect(() =>
      createConfiguredSelector(settings, classifierProviders, {}),
    ).toThrow(/baseUrl/);
  });

  it("keeps the fixed destination even with extra transport fields or a redirect", async () => {
    const other = "https://other.example/";
    const destinations: string[] = [];
    const connection = { ...resolve(config), url: other, baseUrl: other };
    const classifier = transport({
      ...connection,
      fetch: async (destination) => {
        destinations.push(destination);
        return Response.redirect(other, 307);
      },
    });
    const result = await createClassifierSelector({
      classifier,
      timeoutMs: 1000,
    })(args());
    expect(result.classifierErrorCategory).toBe("http_other");
    expect(destinations).toEqual([url]);
  });

  it.each([
    [400, "http_4xx"],
    [401, "http_auth"],
    [402, "http_4xx"],
    [404, "http_4xx"],
  ])(
    "falls back on HTTP %i without retrying or disclosing the response",
    async (status, category) => {
      const result = await select(
        async () => new Response("unknown model: private details", { status }),
      )(args());
      expect(result).toMatchObject({
        classifier: provider,
        classifierModel: model,
        classifierAttempts: 1,
        classifierErrorCategory: category,
        fallback: "classifier_error",
        effort: "medium",
      });
      expect(JSON.stringify(result)).not.toMatch(
        /gateway-secret|private details/,
      );
    },
  );

  it.each([429, 503])("retries HTTP %i within the deadline", async (status) => {
    let attempts = 0;
    const result = await select(async () =>
      ++attempts === 1 ? new Response(null, { status }) : answer("high"),
    )(args());
    expect(result).toMatchObject({
      classifierAttempts: 2,
      effort: "high",
      fallback: null,
    });
  });

  it("falls back for malformed, missing and unsupported choices", async () => {
    for (const response of [
      new Response("not JSON"),
      Response.json({ answers: {} }),
      answer(2),
      answer("none"),
      answer("extreme"),
    ]) {
      expect(await select(async () => response)(args())).toMatchObject({
        fallback: "classifier_invalid_output",
        effort: "medium",
      });
    }
  });

  it("aborts a stalled request at the deadline", async () => {
    let aborted = false;
    const result = await select(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
      20,
    )(args());
    expect(aborted).toBe(true);
    expect(result.fallback).toBe("classifier_timeout");
  });

  it("propagates client cancellation without fallback", async () => {
    const controller = new AbortController();
    let requestSignal: AbortSignal | null | undefined;
    const pending = select(async (_url, init) => {
      requestSignal = init?.signal;
      controller.abort();
      throw new DOMException("aborted", "AbortError");
    })(args(controller.signal));
    await expect(pending).rejects.toBeInstanceOf(ClassificationCancelledError);
    expect(requestSignal?.aborted).toBe(true);
  });
});
