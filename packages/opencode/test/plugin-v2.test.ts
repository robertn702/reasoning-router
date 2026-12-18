import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  Agent,
  type Credential,
  Integration,
  Model,
  Provider,
} from "@opencode/plugin";
import type { ModelEditor } from "@opencode/plugin/promise/model";
import type { ProviderEditor } from "@opencode/plugin/promise/provider";
import type { Registration } from "@opencode/plugin/promise/registration";
import type {
  SessionHttpRequest,
  SessionHttpResponse,
  SessionRequestKind,
} from "@opencode/plugin/promise/session";
import type { DeepMutable } from "@opencode/plugin/promise/types";
import { Money } from "@opencode/schema/money";
import { Session } from "@opencode/schema/session";
import { MODELS } from "@reasoning-router/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import plugin from "../src/plugin.js";
import type { Host } from "../src/plugin-v2.js";

const originalFetch = globalThis.fetch;
function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string")
    throw new Error("server is not listening on a TCP port");
  return address.port;
}
/** Replaces fetch; the handler sees each call as a Request, the original one when given. */
function mockFetch(
  handler: (request: Request) => Response | Promise<Response> = () =>
    new Response("{}"),
) {
  const fetcher = vi.fn<typeof fetch>(async (input, init) =>
    handler(
      input instanceof Request && init === undefined
        ? input
        : new Request(input, init),
    ),
  );
  globalThis.fetch = fetcher;
  return fetcher;
}
const OPENAI = "@opencode/ai/providers/openai/responses";
const ANTHROPIC = "@opencode/ai/providers/anthropic";
const base = {
  fixedEffort: "high",
  wrap: { openai: ["gw/gpt-6-astra"], anthropic: ["claude/claude-opus-5-5"] },
};
const input = [
  {
    type: "message",
    role: "user",
    content: [{ type: "input_text", text: "first" }],
  },
];
const body = {
  model: "gpt-6-astra",
  input,
  stream: true,
  prompt_cache_key: "ses_test",
};
type EditableModel = DeepMutable<Model.Info>;
type Source = {
  provider: Provider.Info;
  models: Map<string, Model.Info>;
};
const usd = (amount: number) => Money.USDPerMillionTokens.make(amount);
/** A complete source model; `apiID` is the model ID sent upstream. */
const model = (
  providerID: string,
  id: string,
  fields: Partial<Omit<Model.Info, "id" | "modelID" | "providerID">> = {},
  apiID = id,
): Model.Info => ({
  ...Model.Info.default(Provider.ID.make(providerID), Model.ID.make(id)),
  modelID: Model.ID.make(apiID),
  ...fields,
});
const editable = (info: Model.Info): EditableModel => ({
  ...info,
  capabilities: {
    ...info.capabilities,
    input: [...info.capabilities.input],
    output: [...info.capabilities.output],
  },
  variants: [...info.variants],
  cost: [...info.cost],
});
const sources = () =>
  new Map<string, Source>([
    [
      "gw",
      {
        provider: {
          ...Provider.Info.empty(Provider.ID.make("gw")),
          package: OPENAI,
          integrationID: Integration.ID.make("gw"),
          settings: {
            baseURL: "https://a.test/v1",
            apiKey: "config-key",
            transport: "websocket",
          },
          headers: { "x-source": "provider" },
          body: { top: true },
        },
        models: new Map([
          [
            "gpt-6-astra",
            model("gw", "gpt-6-astra", {
              settings: { extra: 1 },
              headers: { "x-model": "yes" },
              body: { model: true },
              limit: { context: 123, output: 32_000 },
              cost: [
                {
                  input: usd(1),
                  output: usd(2),
                  cache: { read: usd(3), write: usd(4) },
                },
              ],
              variants: [{ id: Model.VariantID.make("high") }],
            }),
          ],
        ]),
      },
    ],
    [
      "claude",
      {
        provider: {
          ...Provider.Info.empty(Provider.ID.make("claude")),
          package: ANTHROPIC,
          integrationID: Integration.ID.make("claude"),
          settings: { baseURL: "https://claude.test/v1" },
        },
        models: new Map([
          [
            "claude-opus-5-5",
            model("claude", "claude-opus-5-5", {
              limit: { context: 456, output: 32_000 },
            }),
          ],
          [
            "claude-sonnet-5-5",
            model("claude", "claude-sonnet-5-5", {
              limit: { context: 456, output: 32_000 },
            }),
          ],
        ]),
      },
    ],
  ]);
const oauthCredential = (access: string): Credential.Value => ({
  type: "oauth",
  methodID: Integration.MethodID.make("oauth"),
  refresh: "",
  access,
  expires: 0,
});

async function host(
  options: Record<string, unknown> = base,
  source = sources(),
  credentials: Record<string, Credential.Value> = {},
) {
  const registrations: Parameters<ProviderEditor["add"]>[0][] = [];
  const aliases = new Map<string, EditableModel>();
  const hooks = new Map<string, (event: any) => Promise<void> | void>();
  let providerTransform!: (editor: ProviderEditor) => void;
  let modelTransform!: (editor: ModelEditor) => void;
  const registration: Registration = { dispose: async () => {} };
  const ctx: Host = {
    options,
    provider: {
      async transform(callback) {
        providerTransform = callback;
        return registration;
      },
    },
    model: {
      async transform(callback) {
        modelTransform = callback;
        return registration;
      },
    },
    integration: {
      connection: {
        async active(id) {
          const credential = credentials[id];
          return credential
            ? { type: "credential", id, label: id, method: credential.type }
            : undefined;
        },
        async resolve(connection) {
          return connection.type === "credential"
            ? credentials[connection.id]
            : undefined;
        },
      },
    },
    session: {
      async hook(name, callback, scope) {
        expect(scope).toEqual({ providerID: "reasoning-router" });
        hooks.set(name, callback);
        return registration;
      },
    },
  };
  const cleanup = await plugin.setup(ctx);
  const providerEditor: ProviderEditor = {
    list: () => [],
    get: () => undefined,
    add(input) {
      registrations.push(input);
      for (const info of input.models) aliases.set(info.id, editable(info));
    },
    update() {},
    remove() {},
    models: { set() {}, update() {}, remove() {} },
  };
  const modelEditor: ModelEditor = {
    list: () => [],
    get(providerID, modelID) {
      const found = source.get(providerID)?.models.get(modelID);
      return found ? editable(found) : aliases.get(modelID);
    },
    update(_providerID, modelID, update) {
      const alias = aliases.get(modelID);
      if (alias) update(alias);
    },
    remove(_providerID, modelID) {
      aliases.delete(modelID);
    },
    default: { get: () => undefined, set() {} },
    provider: {
      list: () => [...source.values()],
      get: (providerID) => source.get(providerID),
    },
  };
  const providerPass = () => {
    aliases.clear();
    providerTransform(providerEditor);
  };
  const modelPass = () => {
    modelTransform(modelEditor);
  };
  const reload = () => {
    providerPass();
    modelPass();
  };
  reload();
  const event = (
    data: unknown = body,
    init: {
      model?: string;
      kind?: SessionRequestKind;
      url?: string;
      headers?: Record<string, string>;
      signal?: AbortSignal;
    } = {},
  ): SessionHttpRequest => ({
    sessionID: Session.ID.make("ses_test"),
    agent: Agent.ID.make("build"),
    model: {
      providerID: Provider.ID.make("reasoning-router"),
      id: Model.ID.make(init.model ?? "gpt-6-astra"),
    },
    kind: init.kind ?? "primary",
    request: new Request(init.url ?? "https://a.test/v1/responses", {
      method: "POST",
      headers: {
        authorization: "Bearer config-key",
        "content-type": "application/json",
        ...init.headers,
      },
      body: JSON.stringify(data),
      signal: init.signal,
    }),
  });
  const exchange = async (
    data: unknown = body,
    init: Parameters<typeof event>[1] = {},
  ) => {
    const call = event(data, init);
    await hooks.get("http.request")!(call);
    const response: SessionHttpResponse = {
      ...call,
      response: await fetch(call.request),
    };
    await hooks.get("http.response")!(response);
    return { request: call.request, response: response.response };
  };
  return {
    registrations,
    aliases,
    hooks,
    cleanup,
    reload,
    providerPass,
    modelPass,
    event,
    exchange,
  };
}

async function withLog<T>(run: (path: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "jev-v2-"));
  try {
    return await run(join(dir, "nested", "decisions.jsonl"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const decisions = async (path: string) => {
  await vi.waitFor(async () =>
    expect((await readFile(path, "utf8").catch(() => "")).trim()).not.toBe(""),
  );
  return (await readFile(path, "utf8"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
};
const collectGarbage = async () => {
  const gc = globalThis.gc;
  if (!gc) throw new Error("vitest workers must run with --expose-gc");
  gc();
  await new Promise((resolve) => setTimeout(resolve, 10));
  gc();
};

beforeEach(() => {
  for (const name of [
    "REASONING_ROUTER_CLASSIFIER",
    "REASONING_ROUTER_CLASSIFIER_API_KEY",
    "REASONING_ROUTER_CLASSIFIER_BASE_URL",
    "REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID",
    "REASONING_ROUTER_CLASSIFIER_MODEL",
  ])
    vi.stubEnv(name, undefined);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("V2 wrap aliases", () => {
  const invalidOptions: [Record<string, unknown>, string][] = [
    [{}, "wrap must"],
    [{ wrap: {} }, "wrap must"],
    [{ wrap: { unknown: ["gw/gpt-6-astra"] } }, "unknown wrap group"],
    [{ wrap: { openai: [] } }, "nonempty array"],
    [{ wrap: { openai: ["invalid"] } }, "provider/model refs"],
    ...[
      "upstreamBaseURL",
      "upstreamApiKey",
      "anthropicUpstreamBaseURL",
      "anthropicUpstreamApiKey",
    ].map((key): [Record<string, unknown>, string] => [
      { ...base, [key]: "old" },
      `${key} was removed`,
    ]),
    [
      {
        ...base,
        profiles: {
          "my-profile": {
            model: "claude/claude-sonnet-5-5",
            instructions: "x",
          },
        },
      },
      "must be one of the wrap refs",
    ],
    [
      {
        ...base,
        profiles: {
          "claude-sonnet-5-5": {
            model: "anthropic/claude-opus-5-5",
            instructions: "x",
          },
        },
      },
      "conflicts with a registered model name",
    ],
    [
      {
        ...base,
        wrap: { anthropic: ["claude/claude-sonnet-5-5"] },
        profiles: {
          "my-profile": {
            model: "claude/claude-sonnet-5-5",
            instructions: "  ",
          },
        },
      },
      "instructions must be a nonempty string",
    ],
    [
      {
        ...base,
        profiles: {
          "my-profile": {
            model: "claude/claude-opus-5-5",
            instructions: "x",
            extra: true,
          },
        },
      },
      "unknown profile option extra",
    ],
  ];
  it.each(invalidOptions)(
    "rejects invalid setup options %j",
    async (options, error) => {
      await expect(host(options)).rejects.toThrow(error);
    },
  );

  it("registers placeholders, copies late source metadata, removes unused aliases and survives reload", async () => {
    const h = await host();
    expect(h.registrations[0]?.info).toMatchObject({
      id: "reasoning-router",
      settings: { transport: "http" },
    });
    expect(h.registrations[0]?.models.map((model) => model.id)).toEqual(
      MODELS.map((model) => model.id),
    );
    expect([...h.aliases.keys()].sort()).toEqual([
      "claude-opus-5-5",
      "gpt-6-astra",
    ]);
    expect(h.aliases.get("gpt-6-astra")).toMatchObject({
      name: "GPT-6 Astra",
      modelID: "gpt-6-astra",
      limit: { context: 123 },
      cost: [
        {
          input: usd(1),
          output: usd(2),
          cache: { read: usd(3), write: usd(4) },
        },
      ],
      variants: [],
      settings: {
        baseURL: "https://a.test/v1",
        apiKey: "config-key",
        extra: 1,
      },
      headers: { "x-source": "provider", "x-model": "yes" },
      body: { top: true, model: true },
    });
    expect(h.aliases.get("gpt-6-astra")).toMatchObject({ transport: "http" });
    expect(h.aliases.get("gpt-6-astra")?.settings).not.toHaveProperty(
      "transport",
    );
    h.reload();
    expect([...h.aliases.keys()].sort()).toEqual([
      "claude-opus-5-5",
      "gpt-6-astra",
    ]);
    h.cleanup();
  });

  it("wraps Claude Sonnet 5.5 from a native Anthropic provider", async () => {
    const h = await host({
      ...base,
      wrap: { anthropic: ["claude/claude-sonnet-5-5"] },
    });
    expect(h.aliases.get("claude-sonnet-5-5")).toMatchObject({
      modelID: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
    });
    h.cleanup();
  });

  it("wraps a configured custom model profile without a registry entry", async () => {
    const source = sources();
    source
      .get("claude")!
      .models.set("claude-fable-5-2", model("claude", "claude-fable-5-2"));
    const upstreamModels: string[] = [];
    mockFetch(async (request) => {
      upstreamModels.push((await request.json()).model);
      return new Response("{}", {
        headers: { "content-type": "application/json" },
      });
    });
    const h = await host(
      {
        fixedEffort: "high",
        wrap: { anthropic: ["claude/claude-fable-5-2"] },
        modelProfiles: {
          "claude-fable-5-2": {
            provider: "anthropic",
            name: "Claude Fable 5.2",
            supportedEfforts: ["low", "medium", "high", "xhigh", "max"],
            defaultBaseEffort: "high",
          },
        },
      },
      source,
    );
    expect(h.registrations[0]!.models.map((entry) => entry.id)).toContain(
      "claude-fable-5-2",
    );
    expect(h.aliases.get("claude-fable-5-2")).toMatchObject({
      id: "claude-fable-5-2",
      modelID: "claude-fable-5-2",
      name: "Claude Fable 5.2",
    });
    const response = await h.exchange(
      {
        model: "claude-fable-5-2",
        messages: [{ role: "user", content: "hi" }],
      },
      {
        model: "claude-fable-5-2",
        url: "https://claude.test/v1/messages",
        headers: { "x-api-key": "tenant" },
      },
    );
    expect(response.response.status).toBe(200);
    await response.response.text();
    expect(upstreamModels).toEqual(["claude-fable-5-2"]);
    h.cleanup();
  });

  it("rejects invalid custom model profile options", async () => {
    await expect(
      host({
        ...base,
        modelProfiles: {
          "claude-fable-5-2": {
            provider: "anthropic",
            supportedEfforts: ["low", "medium", "high", "xhigh", "max"],
            defaultBaseEffort: "high",
            extra: true,
          },
        },
      }),
    ).rejects.toThrow("unknown modelProfiles option extra");
    await expect(
      host({
        ...base,
        modelProfiles: {
          "claude-fable-5-2": {
            provider: "anthropic",
            supportedEfforts: ["low"],
            defaultBaseEffort: "low",
          },
        },
      }),
    ).rejects.toThrow("does not support fixedEffort high");
  });

  it("exposes configured profiles with classifier instructions and logs the profile", async () =>
    withLog(async (path) => {
      const classifierRequests: any[] = [];
      const upstreamModels: string[] = [];
      mockFetch(async (request) => {
        if (request.url.includes("api.typesafe.ai")) {
          classifierRequests.push(await request.json());
          return new Response(
            JSON.stringify({
              answers: { effort: { type: "choice", choice: "xhigh" } },
            }),
            { headers: { "content-type": "application/json" } },
          );
        }
        upstreamModels.push((await request.json()).model);
        return new Response("{}", {
          headers: { "content-type": "application/json" },
        });
      });
      const instructions =
        "Choose xhigh when the work is UI or front-end: React components, CSS, layout, screenshots or visual review. Otherwise use normal judgment.";
      const h = await host({
        classifier: { provider: "jev", apiKey: "jev" },
        wrap: { anthropic: ["claude/claude-sonnet-5-5"] },
        profiles: {
          "claude-sonnet-5-5-fullstack": {
            model: "claude/claude-sonnet-5-5",
            instructions,
          },
        },
        decisionsLogPath: path,
      });
      expect(h.registrations[0]!.models.map((model) => model.id)).toContain(
        "claude-sonnet-5-5-fullstack",
      );
      expect([...h.aliases.keys()].sort()).toEqual([
        "claude-sonnet-5-5",
        "claude-sonnet-5-5-fullstack",
      ]);
      expect(h.aliases.get("claude-sonnet-5-5-fullstack")).toMatchObject({
        id: "claude-sonnet-5-5-fullstack",
        modelID: "claude-sonnet-5-5",
        name: "claude-sonnet-5-5-fullstack",
      });
      const request = (model: string) => ({
        model,
        messages: [{ role: "user", content: "hi" }],
      });
      const send = (eventModel: string) =>
        h.exchange(request("claude-sonnet-5-5"), {
          model: eventModel,
          url: "https://claude.test/v1/messages",
          headers: { "x-api-key": "tenant" },
        });
      await (await send("claude-sonnet-5-5")).response.text();
      await (await send("claude-sonnet-5-5-fullstack")).response.text();
      expect(classifierRequests[0].questions.effort.instructions).toBe(
        "Select the reasoning effort for the next model call.",
      );
      expect(classifierRequests[1].questions.effort.instructions).toBe(
        `Select the reasoning effort for the next model call.\n\n${instructions}`,
      );
      expect(upstreamModels).toEqual([
        "claude-sonnet-5-5",
        "claude-sonnet-5-5",
      ]);
      await vi.waitFor(async () =>
        expect((await decisions(path)).length).toBe(2),
      );
      const logged = await decisions(path);
      expect(logged[0]).not.toHaveProperty("profile");
      expect(logged[1]).toMatchObject({
        profile: "claude-sonnet-5-5-fullstack",
        model: "claude-sonnet-5-5",
        effort: "xhigh",
      });
      h.reload();
      expect([...h.aliases.keys()].sort()).toEqual([
        "claude-sonnet-5-5",
        "claude-sonnet-5-5-fullstack",
      ]);
      expect(h.aliases.get("claude-sonnet-5-5-fullstack")).toMatchObject({
        modelID: "claude-sonnet-5-5",
      });
      h.cleanup();
    }));

  it("rejects profile aliases when the source ref fails resolution", async () => {
    const h = await host({
      ...base,
      wrap: { anthropic: ["absent/claude-sonnet-5-5"] },
      profiles: {
        "claude-sonnet-5-5-fullstack": {
          model: "absent/claude-sonnet-5-5",
          instructions: "Choose xhigh for UI work.",
        },
      },
    });
    await expect(
      h.exchange(
        {
          model: "claude-sonnet-5-5",
          messages: [{ role: "user", content: "hi" }],
        },
        { model: "claude-sonnet-5-5-fullstack" },
      ),
    ).rejects.toThrow("source model absent/claude-sonnet-5-5 not found");
    h.cleanup();
  });

  it("records a profile without classifier instructions when fixedEffort is set", async () =>
    withLog(async (path) => {
      const fetcher = mockFetch(async () => new Response("{}"));
      const h = await host({
        fixedEffort: "high",
        wrap: { anthropic: ["claude/claude-sonnet-5-5"] },
        profiles: {
          "claude-sonnet-5-5-fullstack": {
            model: "claude/claude-sonnet-5-5",
            instructions: "Choose xhigh for UI work.",
          },
        },
        decisionsLogPath: path,
      });
      await (
        await h.exchange(
          {
            model: "claude-sonnet-5-5",
            messages: [{ role: "user", content: "hi" }],
          },
          {
            model: "claude-sonnet-5-5-fullstack",
            url: "https://claude.test/v1/messages",
            headers: { "x-api-key": "tenant" },
          },
        )
      ).response.text();
      expect(
        fetcher.mock.calls.some(([input]) =>
          String(input).includes("api.typesafe.ai"),
        ),
      ).toBe(false);
      expect((await decisions(path))[0]).toMatchObject({
        profile: "claude-sonnet-5-5-fullstack",
        model: "claude-sonnet-5-5",
        effort: "high",
        fallback: null,
      });
      h.cleanup();
    }));

  const capabilities = (input: string[]) => ({
    tools: true,
    input,
    output: ["text"],
  });

  it("advertises PDF input for an alias whose source accepts PDFs", async () => {
    const source = sources();
    source.get("claude")!.models.set(
      "claude-opus-5-5",
      model("claude", "claude-opus-5-5", {
        capabilities: capabilities(["text", "image", "pdf"]),
      }),
    );
    const h = await host(base, source);
    expect(h.aliases.get("claude-opus-5-5")?.capabilities).toEqual(
      capabilities(["text", "image", "pdf"]),
    );
    h.cleanup();
  });

  it("advertises neither image nor PDF input for a text-only source", async () => {
    const source = sources();
    source
      .get("gw")!
      .models.set(
        "gpt-6-astra",
        model("gw", "gpt-6-astra", { capabilities: capabilities(["text"]) }),
      );
    const h = await host(base, source);
    expect(h.aliases.get("gpt-6-astra")?.capabilities).toEqual(
      capabilities(["text"]),
    );
    h.cleanup();
  });

  it("registers text-only placeholders and keeps them for an unresolved source", async () => {
    const h = await host({ ...base, wrap: { openai: ["absent/gpt-6-astra"] } });
    for (const placeholder of h.registrations[0]!.models)
      expect(placeholder.capabilities).toEqual(capabilities(["text"]));
    expect(h.aliases.get("gpt-6-astra")?.capabilities).toEqual(
      capabilities(["text"]),
    );
    h.cleanup();
  });

  it("forwards PDF parts upstream unchanged on both wires", async () => {
    const pdf = "JVBERi0xLjQK";
    const bodies: any[] = [];
    mockFetch(async (request) => {
      bodies.push(await request.json());
      return new Response("{}");
    });
    const h = await host();
    const document = {
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: pdf },
      title: "State Articles.pdf",
      cache_control: { type: "ephemeral" },
    };
    const claude = {
      role: "user",
      content: [document, { type: "text", text: "summarize" }],
    };
    await h.exchange(
      { model: "claude-opus-5-5", messages: [claude] },
      {
        model: "claude-opus-5-5",
        url: "https://claude.test/v1/messages",
        headers: { "x-api-key": "tenant" },
      },
    );
    const file = {
      type: "input_file",
      filename: "State Articles.pdf",
      file_data: `data:application/pdf;base64,${pdf}`,
    };
    const openai = {
      type: "message",
      role: "user",
      content: [file, { type: "input_text", text: "summarize" }],
    };
    await h.exchange({ ...body, input: [openai] });
    expect(bodies[0].messages.at(-1)).toEqual(claude);
    expect(bodies[1].input.at(-1)).toEqual(openai);
    h.cleanup();
  });

  it.each([
    ["missing", { openai: ["absent/gpt-6-astra"] }, "not found"],
    ["non-profile", { openai: ["gw/other"] }, "not found"],
    [
      "duplicate",
      { openai: ["gw/gpt-6-astra", "gw/gpt-6-astra"] },
      "duplicate wrap profile",
    ],
  ])("reports %s registry errors on request", async (_label, wrap, error) => {
    const h = await host({ ...base, wrap });
    await expect(h.exchange()).rejects.toThrow(error);
    h.cleanup();
  });

  it("validates the resolved API model ID and package, not just the source ref", async () => {
    const source = sources();
    source.get("gw")!.models.set("other", model("gw", "other"));
    const unsupported = await host(
      { ...base, wrap: { openai: ["gw/other"] } },
      source,
    );
    await expect(unsupported.exchange()).rejects.toThrow(
      "not a registered openai profile",
    );
    unsupported.cleanup();
    const gw = source.get("gw")!.models;
    gw.set("gpt-6-astra", { ...gw.get("gpt-6-astra")!, package: ANTHROPIC });
    const mismatch = await host(
      { ...base, wrap: { openai: ["gw/gpt-6-astra"] } },
      source,
    );
    await expect(mismatch.exchange()).rejects.toThrow(
      `requires package ${OPENAI}`,
    );
    mismatch.cleanup();
    gw.set("alias", model("gw", "alias", { package: OPENAI }, "gpt-6-astra"));
    const resolved = await host(
      { ...base, wrap: { openai: ["gw/alias"] } },
      source,
    );
    expect([...resolved.aliases.keys()]).toEqual(["gpt-6-astra"]);
    resolved.cleanup();
  });

  it("accepts the built-in OpenAI package without changing its source model", async () => {
    const source = sources();
    const gw = source.get("gw")!;
    source.set("gw", {
      ...gw,
      provider: { ...gw.provider, package: "@opencode/ai/providers/openai" },
    });
    const h = await host(base, source);
    expect(h.aliases.get("gpt-6-astra")?.package).toBe(
      "@opencode/ai/providers/openai",
    );
    mockFetch();
    expect((await h.exchange()).request.url).toBe(
      "https://a.test/v1/responses",
    );
    h.cleanup();
  });

  it("rejects primary non-generation routes without forwarding or classifying", async () => {
    const fetcher = mockFetch();
    const h = await host();
    await expect(
      h.exchange(body, { url: "https://a.test/v1/chat/completions" }),
    ).rejects.toThrow("alias requires /responses");
    expect(fetcher).not.toHaveBeenCalled();
    h.cleanup();
  });

  it("passes a non-generation route through for auxiliary calls", async () => {
    mockFetch();
    const h = await host();
    const sent = await h.exchange(body, {
      kind: "title",
      url: "https://a.test/v1/chat/completions",
    });
    expect(sent.request.url).toBe("https://a.test/v1/chat/completions");
    h.cleanup();
  });

  it("reports the typo, not a duplicate of a valid profile, and rejects every alias", async () => {
    const h = await host({
      ...base,
      wrap: {
        openai: ["gw/typo", "gw/gpt-6-astra"],
        anthropic: ["claude/claude-opus-5-5"],
      },
    });
    await expect(h.exchange()).rejects.toThrow(
      "source model gw/typo not found",
    );
    await expect(
      h.exchange(
        {
          model: "claude-opus-5-5",
          messages: [{ role: "user", content: "hi" }],
        },
        { model: "claude-opus-5-5" },
      ),
    ).rejects.toThrow("source model gw/typo not found");
    expect(h.aliases.has("gpt-6-astra")).toBe(true);
    h.cleanup();
  });

  it("keeps active aliases during provider-transform reload, then atomically updates them", async () => {
    mockFetch();
    const h = await host();
    h.providerPass();
    expect((await h.exchange()).response.status).toBe(200);
    h.modelPass();
    expect((await h.exchange()).response.status).toBe(200);
    h.cleanup();
  });

  it("pins HTTP transport over a source model's top-level websocket preference", async () => {
    const source = sources();
    Object.assign(source.get("gw")!.models.get("gpt-6-astra")!, {
      transport: "websocket",
    });
    const h = await host(base, source);
    expect(h.aliases.get("gpt-6-astra")).toMatchObject({ transport: "http" });
    h.cleanup();
  });

  it("uses a present wire auth header unchanged without resolving an OAuth integration", async () => {
    mockFetch();
    const h = await host(base, sources(), {
      gw: oauthCredential("token"),
    });
    const call = h.event();
    const original = call.request;
    await h.hooks.get("http.request")!(call);
    expect(call.request.headers.get("authorization")).toBe("Bearer config-key");
    expect(call.request).not.toBe(original); // Only routing replaces the original.
    h.cleanup();
  });

  it("injects an integration key into the original Request headers for auxiliary calls", async () => {
    const h = await host(base, sources(), {
      gw: { type: "key", key: "stored" },
    });
    const call = h.event(body, {
      kind: "title",
      headers: { authorization: "" },
    });
    const original = call.request;
    await h.hooks.get("http.request")!(call);
    expect(call.request).toBe(original);
    expect(original.headers.get("authorization")).toBe("Bearer stored");
    h.cleanup();
  });

  it("rewrites primary requests, logs correlated metadata, and preserves origin and credential lineage isolation", async () => {
    const dir = await mkdtemp(join(tmpdir(), "jev-wrap-"));
    try {
      const path = join(dir, "events.jsonl");
      const bodies: any[] = [];
      mockFetch(async (request) => {
        bodies.push(await request.json());
        return new Response(JSON.stringify({ status: "completed" }), {
          headers: { "content-type": "application/json" },
        });
      });
      const h = await host({ ...base, decisionsLogPath: path });
      const send = async (url: string, authorization: string, data: any) =>
        (
          await h.exchange(data, { url, headers: { authorization } })
        ).response.text();
      await send("https://a.test/v1/responses", "Bearer a", body);
      const next = {
        ...body,
        input: [
          ...input,
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "done" }],
          },
          {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "next" }],
          },
        ],
      };
      await send("https://a.test/v1/responses", "Bearer a", next);
      await send("https://b.test/v1/responses", "Bearer a", next);
      await send("https://a.test/v1/responses", "Bearer b", next);
      expect(bodies[0].input[0].type).toBe("configuration_update");
      expect(
        bodies[1].input.filter(
          (item: any) => item.type === "configuration_update",
        ),
      ).toHaveLength(1);
      await vi.waitFor(async () =>
        expect((await readFile(path, "utf8")).trim().split("\n")).toHaveLength(
          4,
        ),
      );
      expect(
        (await readFile(path, "utf8"))
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line).lineage_status),
      ).toEqual(["new", "preserved", "new", "new"]);
      expect(
        JSON.parse((await readFile(path, "utf8")).trim().split("\n")[0]!),
      ).toMatchObject({
        session: "ses_test",
        effort: "high",
        event: "ReasoningDecision",
      });
      h.cleanup();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("logs a valid turn-id header as turn_id and otherwise a random UUID", async () =>
    withLog(async (path) => {
      const turn = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
      const other = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
      let received: Headers | undefined;
      mockFetch(async (request) => {
        received = request.headers;
        return new Response("{}");
      });
      const h = await host({ ...base, decisionsLogPath: path });
      const cases: Record<string, string>[] = [
        { "x-reasoning-router-turn-id": turn, "x-opencode-turn-id": other },
        { "x-opencode-turn-id": other },
        { "x-reasoning-router-turn-id": "invalid" },
        {},
      ];
      for (const headers of cases) {
        await (await h.exchange(body, { headers })).response.text();
        expect(received!.get("x-reasoning-router-turn-id")).toBeNull();
        expect(received!.get("x-opencode-turn-id")).toBeNull();
      }
      await vi.waitFor(async () =>
        expect((await readFile(path, "utf8")).trim().split("\n")).toHaveLength(
          4,
        ),
      );
      const ids = (await decisions(path)).map((line) => line.turn_id);
      expect(ids.slice(0, 2)).toEqual([turn, other]);
      for (const id of ids.slice(2)) {
        expect(id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        );
        expect([turn, other, "invalid"]).not.toContain(id);
      }
      expect(ids[2]).not.toBe(ids[3]);
      h.cleanup();
    }));

  it("injects a stored OpenAI key into an auxiliary title request", async () => {
    mockFetch();
    const h = await host(base, sources(), {
      gw: { type: "key", key: "stored" },
    });
    const title = await h.exchange(body, {
      kind: "title",
      headers: { authorization: "" },
    });
    expect(title.request.headers.get("authorization")).toBe("Bearer stored");
    expect(await title.request.clone().json()).toEqual(body);
    h.cleanup();
  });

  it("leaves compaction requests untouched", async () => {
    mockFetch();
    const h = await host();
    const compact = await h.exchange(body, {
      kind: "compaction",
      url: "https://a.test/v1/responses/compact",
    });
    expect(await compact.request.clone().json()).toEqual(body);
    h.cleanup();
  });

  it("injects an Anthropic integration key and avoids redirects", async () => {
    mockFetch();
    const h = await host(base, sources(), {
      claude: { type: "key", key: "claude-key" },
    });
    const claude = await h.exchange(
      { model: "claude-opus-5-5", messages: [{ role: "user", content: "hi" }] },
      {
        model: "claude-opus-5-5",
        url: "https://claude.test/v1/messages",
        headers: { authorization: "", "x-api-key": "" },
      },
    );
    expect(claude.request.headers.get("x-api-key")).toBe("claude-key");
    expect(claude.request.redirect).toBe("manual");
    h.cleanup();
  });

  it("rejects an OAuth source without an existing wire credential", async () => {
    const oauth = await host(base, sources(), {
      gw: oauthCredential("token"),
    });
    await expect(
      oauth.exchange(body, { headers: { authorization: "" } }),
    ).rejects.toThrow("uses OAuth");
    oauth.cleanup();
  });

  it("rejects a source without an API key", async () => {
    const missing = await host();
    await expect(
      missing.exchange(body, { headers: { authorization: "" } }),
    ).rejects.toThrow("has no API key");
    missing.cleanup();
  });

  it("rejects mismatched primary wire and guards websocket overrides", async () => {
    const h = await host();
    await expect(
      h.exchange(body, { url: "https://a.test/v1/messages" }),
    ).rejects.toThrow("alias requires /responses");
    expect(() => h.hooks.get("experimental.ws.handshake")!({})).toThrow(
      "reasoning-router requires transport: http",
    );
    h.cleanup();
  });

  it.each([
    [{ ...body, truncation: "auto" }, "truncation"],
    [{ ...body, reasoning: { mode: "pro" } }, "reasoning.mode"],
    [{ ...body, model: "other" }, "request.model"],
  ])(
    "rejects unsupported primary input before fetching",
    async (data, message) => {
      const fetcher = mockFetch();
      const h = await host();
      await expect(h.exchange(data)).rejects.toThrow(message);
      expect(fetcher).not.toHaveBeenCalled();
      h.cleanup();
    },
  );

  it("streams chunks incrementally and cancels the upstream on consumer cancellation", async () => {
    let push!: (chunk: Uint8Array) => void;
    let cancelled = false;
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (chunk) => controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    mockFetch(
      async () =>
        new Response(upstream, {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    const h = await host();
    const result = await h.exchange();
    const bytes = new TextEncoder().encode("data: chunk\n\n");
    push(bytes);
    const reader = result.response.body!.getReader();
    expect((await reader.read()).value).toEqual(bytes);
    await reader.cancel();
    expect(cancelled).toBe(true);
    h.cleanup();
  });

  it("limits actual request bytes before classification", async () => {
    const fetcher = mockFetch();
    const h = await host({ ...base, maxRequestBytes: 16 });
    await expect(h.exchange()).rejects.toThrow("request_too_large (413)");
    expect(fetcher).not.toHaveBeenCalled();
    h.cleanup();
  });

  it("rejects declared oversize content-length before classification", async () => {
    const fetcher = mockFetch();
    const h = await host({ ...base, maxRequestBytes: 2 });
    const call = h.event(body, { headers: { "content-length": "999" } });
    await expect(h.hooks.get("http.request")!(call)).rejects.toThrow(
      "request_too_large (413)",
    );
    expect(fetcher).not.toHaveBeenCalled();
    h.cleanup();
  });

  it("falls back to a validated effort when Jev times out", async () =>
    withLog(async (path) => {
      const upstream: any[] = [];
      mockFetch((request) =>
        request.url.includes("api.typesafe.ai")
          ? new Promise<Response>((_resolve, reject) =>
              request.signal.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError")),
              ),
            )
          : (async () => {
              upstream.push(await request.json());
              return new Response("{}", {
                headers: { "content-type": "application/json" },
              });
            })(),
      );
      const h = await host({
        classifier: { provider: "jev", apiKey: "jev", timeoutMs: 5 },
        wrap: base.wrap,
        maxRetries: 0,
        fallbackEffort: "low",
        decisionsLogPath: path,
      });
      await (await h.exchange()).response.text();
      expect(upstream[0].input[0]).toEqual({
        type: "configuration_update",
        reasoning: { effort: "low" },
      });
      expect((await decisions(path))[0]).toMatchObject({
        effort: "low",
        fallback: "classifier_timeout",
        outcome: "completed",
      });
      h.cleanup();
    }));

  it("selects Clef from the classifier environment variables", async () =>
    withLog(async (path) => {
      const classifierUrls: string[] = [];
      mockFetch(async (request) => {
        if (!request.url.startsWith("https://api.cloudflare.com/"))
          return new Response("{}", {
            headers: { "content-type": "application/json" },
          });
        classifierUrls.push(request.url);
        expect((await request.json()).model).toBe("clef-flash");
        return new Response(
          JSON.stringify({
            success: true,
            result: { answers: { effort: { choice: "high" } } },
          }),
        );
      });
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER", "clef");
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER_API_KEY", "cf-token");
      vi.stubEnv(
        "REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID",
        "0123456789abcdef0123456789abcdef",
      );
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER_MODEL", "clef-flash");
      const h = await host({ wrap: base.wrap, decisionsLogPath: path });
      await (await h.exchange()).response.text();
      expect(classifierUrls).toEqual([
        "https://api.cloudflare.com/client/v4/accounts/0123456789abcdef0123456789abcdef/ai/run/@cf/cloudflare/clef-flash",
      ]);
      expect((await decisions(path))[0]).toMatchObject({
        classifier: "clef",
        effort: "high",
        fallback: null,
      });
      h.cleanup();
    }));

  it("selects OpenAI Decisions from the classifier environment variables", async () =>
    withLog(async (path) => {
      const classifierRequests: Request[] = [];
      mockFetch(async (request) => {
        if (!request.url.endsWith("/v1/decisions"))
          return new Response("{}", {
            headers: { "content-type": "application/json" },
          });
        classifierRequests.push(request);
        return new Response(
          JSON.stringify({
            answers: [{ type: "choice", name: "effort", choice: "high" }],
          }),
        );
      });
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER", "openai-decisions");
      vi.stubEnv("REASONING_ROUTER_CLASSIFIER_API_KEY", "sk-classifier");
      vi.stubEnv(
        "REASONING_ROUTER_CLASSIFIER_BASE_URL",
        "https://eu.api.openai.com/v1",
      );
      const h = await host({ wrap: base.wrap, decisionsLogPath: path });
      await (await h.exchange()).response.text();
      expect(classifierRequests.map((request) => request.url)).toEqual([
        "https://eu.api.openai.com/v1/decisions",
      ]);
      expect(classifierRequests[0]!.headers.get("authorization")).toBe(
        "Bearer sk-classifier",
      );
      expect((await classifierRequests[0]!.json()).model).toBe("gpt-6-luna");
      expect((await decisions(path))[0]).toMatchObject({
        classifier: "openai-decisions",
        effort: "high",
        fallback: null,
      });
      h.cleanup();
    }));

  it.each([
    ["vercel", "https://ai-gateway.vercel.sh/typesafe/v1/systemone"],
    ["openrouter", "https://openrouter.ai/api/v1/decisions"],
  ])(
    "selects %s with a model ID the router has never seen",
    async (provider, url) =>
      withLog(async (path) => {
        const classifierRequests: Request[] = [];
        mockFetch(async (request) => {
          if (request.url !== url)
            return new Response("{}", {
              headers: { "content-type": "application/json" },
            });
          classifierRequests.push(request);
          return new Response(
            JSON.stringify({ answers: { effort: { choice: "high" } } }),
          );
        });
        vi.stubEnv("REASONING_ROUTER_CLASSIFIER_BASE_URL", undefined);
        const h = await host({
          wrap: base.wrap,
          decisionsLogPath: path,
          classifier: {
            provider,
            apiKey: "gateway-key",
            model: "future/decision-99",
          },
        });
        await (await h.exchange()).response.text();
        expect(classifierRequests).toHaveLength(1);
        expect(classifierRequests[0]!.headers.get("authorization")).toBe(
          "Bearer gateway-key",
        );
        expect((await classifierRequests[0]!.json()).model).toBe(
          "future/decision-99",
        );
        expect((await decisions(path))[0]).toMatchObject({
          classifier: provider,
          classifier_model: "future/decision-99",
          effort: "high",
          fallback: null,
        });
        h.cleanup();
      }),
  );

  it("session cancellation aborts classification without starting upstream generation", async () => {
    const upstream = vi.fn<(request: Request) => Promise<Response>>();
    mockFetch((request) =>
      request.url.includes("api.typesafe.ai")
        ? new Promise<Response>((_resolve, reject) =>
            request.signal.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          )
        : upstream(request),
    );
    const h = await host({
      classifier: { provider: "jev", apiKey: "jev" },
      wrap: base.wrap,
    });
    const controller = new AbortController();
    const call = h.exchange(body, { signal: controller.signal });
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    controller.abort();
    await expect(call).rejects.toThrow("cancelled (499)");
    expect(upstream).not.toHaveBeenCalled();
    h.cleanup();
  });

  it.each([false, true])(
    "retains original Request across forced GC during pre-header cancellation (injected=%s)",
    async (inject) =>
      withLog(async (path) => {
        mockFetch((request) =>
          request.url.includes("api.typesafe.ai")
            ? Promise.resolve(
                new Response(
                  JSON.stringify({ answers: { effort: { choice: "high" } } }),
                ),
              )
            : new Promise<Response>((_resolve, reject) =>
                request.signal.addEventListener("abort", () =>
                  reject(new DOMException("aborted", "AbortError")),
                ),
              ),
        );
        const h = await host(
          {
            classifier: { provider: "jev", apiKey: "jev" },
            wrap: base.wrap,
            maxRetries: 0,
            maxInFlight: 1,
            decisionsLogPath: path,
          },
          sources(),
          inject ? { gw: { type: "key", key: "stored" } } : {},
        );
        const controller = new AbortController();
        const event = h.event(body, {
          signal: controller.signal,
          ...(inject ? { headers: { authorization: "" } } : {}),
        });
        let original: Request | null = event.request;
        const retained = new WeakRef(original);
        await h.hooks.get("http.request")!(event);
        expect(event.request).not.toBe(original);
        original = null;
        const call = fetch(event.request);
        await vi.waitFor(() =>
          expect(globalThis.fetch).toHaveBeenCalledTimes(2),
        );
        await collectGarbage();
        expect(retained.deref()).toBeDefined();
        controller.abort();
        await expect(call).rejects.toThrow();
        expect((await decisions(path))[0]).toMatchObject({
          effort: "high",
          outcome: "failed",
        });
        mockFetch(async (request) =>
          request.url.includes("api.typesafe.ai")
            ? new Response(
                JSON.stringify({ answers: { effort: { choice: "low" } } }),
              )
            : new Response("{}"),
        );
        expect((await h.exchange()).response.status).toBe(200);
        h.cleanup();
      }),
  );

  it("header deadline aborts upstream and records one failure", async () =>
    withLog(async (path) => {
      let aborted = false;
      mockFetch(
        (request) =>
          new Promise<Response>((_resolve, reject) =>
            request.signal.addEventListener("abort", () => {
              aborted = true;
              reject(new DOMException("aborted", "AbortError"));
            }),
          ),
      );
      const h = await host({
        ...base,
        upstreamHeaderTimeoutMs: 5,
        decisionsLogPath: path,
      });
      await expect(h.exchange()).rejects.toThrow();
      expect(aborted).toBe(true);
      expect((await decisions(path))[0].outcome).toBe("failed");
      h.cleanup();
    }));

  it("preserves provider headers but drops internal and hop-by-hop headers", async () => {
    let received: Headers | undefined;
    mockFetch(async (request) => {
      received = request.headers;
      return new Response("{}");
    });
    const h = await host();
    await h.exchange(body, {
      headers: {
        "openai-project": "project",
        "openai-organization": "org",
        "x-reasoning-router-session-id": "ses_secret",
        "x-reasoning-router-turn-id": "8e5bbd8c-5f1c-4b4e-9b3f-2d0d6f1f6a01",
        "x-opencode-session-id": "private",
        "x-opencode-turn-id": "8e5bbd8c-5f1c-4b4e-9b3f-2d0d6f1f6a02",
        connection: "x-hop",
        "x-hop": "no",
        "x-random": "kept",
      },
    });
    expect(received!.get("openai-project")).toBe("project");
    expect(received!.get("openai-organization")).toBe("org");
    expect(received!.get("x-random")).toBe("kept");
    for (const name of [
      "x-reasoning-router-session-id",
      "x-reasoning-router-turn-id",
      "x-opencode-session-id",
      "x-opencode-turn-id",
      "connection",
      "x-hop",
    ])
      expect(received!.get(name)).toBeNull();
    h.cleanup();
  });

  it("passes upstream errors with status and body unchanged", async () => {
    mockFetch(
      async () =>
        new Response('{"error":{"message":"bad"}}', {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "3" },
        }),
    );
    const h = await host();
    const { response } = await h.exchange();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("3");
    expect(await response.text()).toBe('{"error":{"message":"bad"}}');
    h.cleanup();
  });

  it("ignores responses for requests it did not route", async () => {
    const h = await host();
    const original = new Response("untouched");
    const event: SessionHttpResponse = { ...h.event(), response: original };
    await h.hooks.get("http.response")!(event);
    expect(event.response).toBe(original);
    h.cleanup();
  });

  it("rejects and cancels a late response after the header deadline", async () =>
    withLog(async (path) => {
      let cancelled = false;
      mockFetch(
        async () =>
          new Response(
            new ReadableStream({
              cancel() {
                cancelled = true;
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
      );
      const h = await host({
        ...base,
        upstreamHeaderTimeoutMs: 5,
        decisionsLogPath: path,
      });
      const call = h.event();
      await h.hooks.get("http.request")!(call);
      const late = await fetch(call.request);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await expect(
        (async () =>
          h.hooks.get("http.response")!({ ...call, response: late }))(),
      ).rejects.toThrow("upstream_timeout (504)");
      expect(cancelled).toBe(true);
      expect((await decisions(path))[0].outcome).toBe("failed");
      h.cleanup();
    }));

  it("commits OpenAI lineage when consumer cancels after response.completed", async () =>
    withLog(async (path) => {
      const bodies: any[] = [];
      const effort = "high";
      mockFetch(async (request) => {
        bodies.push(await request.json());
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":4,"output_tokens":1}}}\n\n',
                ),
              );
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      });
      const h = await host({
        ...base,
        fixedEffort: effort,
        decisionsLogPath: path,
      });
      const reader = (await h.exchange()).response.body!.getReader();
      await reader.read();
      await reader.cancel();
      expect((await decisions(path))[0]).toMatchObject({
        outcome: "completed",
        input_tokens: 4,
      });
      const next = {
        ...body,
        input: [
          ...input,
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "done" }],
          },
          {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "next" }],
          },
        ],
      };
      await (await h.exchange(next)).response.body!.cancel();
      expect(
        bodies[1].input.filter(
          (item: any) => item.type === "configuration_update",
        ),
      ).toHaveLength(1);
      h.cleanup();
    }));

  it("commits Anthropic lineage when consumer cancels after message_stop", async () =>
    withLog(async (path) => {
      const bodies: any[] = [];
      mockFetch(async (request) => {
        bodies.push(await request.json());
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode(
                  'event: message_stop\ndata: {"type":"message_stop"}\n\n',
                ),
              );
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      });
      const h = await host({ ...base, decisionsLogPath: path });
      const first = { role: "user", content: "first" };
      const send = async (messages: unknown[]) =>
        h.exchange(
          { model: "claude-opus-5-5", messages, stream: true },
          {
            model: "claude-opus-5-5",
            url: "https://claude.test/v1/messages",
            headers: { "x-api-key": "tenant" },
          },
        );
      const reader = (await send([first])).response.body!.getReader();
      await reader.read();
      await reader.cancel();
      expect((await decisions(path))[0].outcome).toBe("completed");
      await (
        await send([
          first,
          { role: "assistant", content: "done" },
          { role: "user", content: "next" },
        ])
      ).response.body!.cancel();
      expect(
        bodies[1].messages.filter((item: any) => item.output_config?.effort),
      ).toHaveLength(1);
      h.cleanup();
    }));

  it("cleanup aborts in-flight work, records each once and rejects new work", async () =>
    withLog(async (path) => {
      let aborted = 0;
      mockFetch(async (request) => {
        request.signal.addEventListener("abort", () => {
          aborted++;
        });
        return new Response(new ReadableStream());
      });
      const h = await host({ ...base, decisionsLogPath: path });
      await h.exchange();
      const pending = h.event();
      await h.hooks.get("http.request")!(pending);
      h.cleanup();
      expect(aborted).toBe(1);
      expect(pending.request.signal.aborted).toBe(true);
      await vi.waitFor(async () =>
        expect((await readFile(path, "utf8")).trim().split("\n")).toHaveLength(
          2,
        ),
      );
      expect((await decisions(path)).map((line) => line.outcome)).toEqual([
        "failed",
        "failed",
      ]);
      await expect(h.exchange()).rejects.toThrow("unavailable (503)");
    }));

  it("fixed effort avoids Jev and logs usage only after downstream reads", async () =>
    withLog(async (path) => {
      mockFetch(async (request) => {
        expect(request.url).not.toContain("api.typesafe.ai");
        expect((await request.json()).reasoning).toEqual({ effort: "medium" });
        return new Response(
          JSON.stringify({
            status: "completed",
            usage: { input_tokens: 3, output_tokens: 2 },
          }),
          { headers: { "content-type": "application/json" } },
        );
      });
      const h = await host({ ...base, decisionsLogPath: path });
      const { response } = await h.exchange();
      expect(await readFile(path, "utf8").catch(() => "")).toBe("");
      await response.text();
      expect((await decisions(path))[0]).toMatchObject({
        effort: "high",
        input_tokens: 3,
        output_tokens: 2,
      });
      h.cleanup();
    }));

  it("isolates Anthropic lineage by key, beta and version", async () =>
    withLog(async (path) => {
      mockFetch(
        async () =>
          new Response(
            JSON.stringify({
              type: "message",
              stop_reason: "end_turn",
              usage: { input_tokens: 1, output_tokens: 1 },
            }),
            { headers: { "content-type": "application/json" } },
          ),
      );
      const h = await host({ ...base, decisionsLogPath: path });
      const first = { role: "user", content: "first" };
      const send = async (
        key: string,
        messages: unknown[],
        headers: Record<string, string> = {},
      ) => {
        const { response } = await h.exchange(
          { model: "claude-opus-5-5", messages },
          {
            model: "claude-opus-5-5",
            url: "https://claude.test/v1/messages",
            headers: { "x-api-key": key, ...headers },
          },
        );
        await response.text();
      };
      await send("tenant-a", [first]);
      const history = [
        first,
        { role: "assistant", content: "done" },
        { role: "user", content: "next" },
      ];
      await send("tenant-a", history);
      await send("tenant-b", history);
      await send("tenant-a", history, { "anthropic-beta": "extra" });
      await send("tenant-a", history, { "anthropic-version": "2024-01-01" });
      await vi.waitFor(async () =>
        expect((await readFile(path, "utf8")).trim().split("\n")).toHaveLength(
          5,
        ),
      );
      expect(
        (await decisions(path)).map((line) => line.lineage_status),
      ).toEqual(["new", "preserved", "new", "new", "new"]);
      h.cleanup();
    }));

  it("normalizes blank Anthropic version and merges beta without rewriting auth", async () => {
    let received: Request | undefined;
    mockFetch(async (request) => {
      received = request;
      return new Response("{}");
    });
    const h = await host();
    await h.exchange(
      { model: "claude-opus-5-5", messages: [{ role: "user", content: "hi" }] },
      {
        model: "claude-opus-5-5",
        url: "https://claude.test/v1/messages",
        headers: {
          "x-api-key": "tenant",
          "anthropic-version": "  ",
          "anthropic-beta": "other",
          "openai-project": "no",
        },
      },
    );
    expect(received!.headers.get("x-api-key")).toBe("tenant");
    expect(received!.headers.get("anthropic-version")).toBe("2023-06-01");
    expect(received!.headers.get("anthropic-beta")).toBe(
      "other,mid-conversation-output-config-2026-07-01",
    );
    expect(received!.headers.get("openai-project")).toBeNull();
    h.cleanup();
  });

  it("uses manual redirects for Anthropic but not OpenAI", async () => {
    const leaked: string[] = [];
    const target = createServer((req, res) => {
      leaked.push(String(req.headers["x-api-key"] ?? ""));
      res.end();
    });
    await new Promise<void>((resolve) =>
      target.listen(0, "127.0.0.1", resolve),
    );
    const targetURL = `http://127.0.0.1:${portOf(target)}/v1/messages`;
    const upstream = createServer((_req, res) => {
      res.writeHead(307, { location: targetURL });
      res.end();
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, "127.0.0.1", resolve),
    );
    const h = await host();
    try {
      const anth = await h.exchange(
        {
          model: "claude-opus-5-5",
          messages: [{ role: "user", content: "hi" }],
        },
        {
          model: "claude-opus-5-5",
          url: `http://127.0.0.1:${portOf(upstream)}/v1/messages`,
          headers: { "x-api-key": "secret" },
        },
      );
      expect(anth.request.redirect).toBe("manual");
      expect(anth.response.status).toBe(307);
      expect(leaked).toEqual([]);
      mockFetch();
      expect((await h.exchange()).request.redirect).toBe("follow");
    } finally {
      h.cleanup();
      upstream.close();
      target.close();
    }
  });

  it("discards failed attempts before routing a different-effort retry", async () => {
    let effort = "high";
    let attempts = 0;
    mockFetch(async (request) =>
      request.url.includes("api.typesafe.ai")
        ? new Response(
            JSON.stringify({ answers: { effort: { choice: effort } } }),
          )
        : ++attempts === 1
          ? Promise.reject(new Error("offline"))
          : new Response("{}"),
    );
    const h = await host({
      classifier: { provider: "jev", apiKey: "jev" },
      wrap: base.wrap,
    });
    await expect(h.exchange()).rejects.toThrow();
    effort = "low";
    expect((await h.exchange()).response.status).toBe(200);
    h.cleanup();
  });

  it("logs one fallback failure without a raw upstream error", async () =>
    withLog(async (path) => {
      mockFetch(async (request) => {
        if (request.url.includes("api.typesafe.ai"))
          return new Response(
            JSON.stringify({ answers: { effort: { choice: "invalid" } } }),
          );
        throw new Error("secret upstream error");
      });
      const h = await host({
        classifier: { provider: "jev", apiKey: "jev" },
        wrap: base.wrap,
        upstreamHeaderTimeoutMs: 5,
        decisionsLogPath: path,
      });
      await expect(h.exchange()).rejects.toThrow();
      const lines = await decisions(path);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        fallback: "classifier_invalid_output",
        outcome: "failed",
      });
      expect(JSON.stringify(lines)).not.toContain("secret upstream error");
      h.cleanup();
    }));

  it("does not interrupt generation when decision logging fails", async () =>
    withLog(async (path) => {
      const blocked = join(path, "decisions.jsonl");
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, "not a directory");
      const diagnostic = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mockFetch(
        async () =>
          new Response("{}", {
            headers: { "content-type": "application/json" },
          }),
      );
      const h = await host({ ...base, decisionsLogPath: blocked });
      expect(await (await h.exchange()).response.text()).toBe("{}");
      await vi.waitFor(() =>
        expect(diagnostic).toHaveBeenCalledWith(
          '{"event":"decision_log_failed"}',
        ),
      );
      h.cleanup();
    }));

  it("records a mid-stream cancellation only once as failed", async () =>
    withLog(async (path) => {
      mockFetch(
        async () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("chunk"));
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
      );
      const h = await host({ ...base, decisionsLogPath: path });
      const reader = (await h.exchange()).response.body!.getReader();
      await reader.read();
      await reader.cancel();
      await reader.cancel();
      const lines = await decisions(path);
      expect(lines).toHaveLength(1);
      expect(lines[0].outcome).toBe("failed");
      h.cleanup();
    }));

  it.each([
    null,
    1,
    [],
    "request",
    { ...body, model: "gpt-5" },
    { ...body, truncation: "auto" },
  ])("rejects malformed JSON shapes before Jev: %j", async (data) => {
    const fetcher = mockFetch();
    const h = await host();
    await expect(h.exchange(data)).rejects.toThrow("invalid_request (400)");
    expect(fetcher).not.toHaveBeenCalled();
    h.cleanup();
  });
});
