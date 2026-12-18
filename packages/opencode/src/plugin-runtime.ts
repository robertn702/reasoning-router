import { createHash } from "node:crypto";

import { classifierProviders } from "@reasoning-router/classifiers";
import {
  anthropicVersion,
  buildPluginUpstreamRequestHeaders,
  classificationPolicySchema,
  createConfiguredSelector,
  createDecisionLogger,
  type EffortSelector,
  MODELS,
  type ModelProfile,
  mergeAnthropicBeta,
  modelProfilesSchema,
  type PreparedRequest,
  type Provider,
  parseConfig,
  parseModelProfiles,
  pickFetchResponseHeaders,
  ResponsesRouter,
  resolveModel,
  UnsupportedInputError,
  UsageObserver,
  universalEffort,
  upstreamHostname,
  validateProfileEfforts,
  validateRequest,
  wireFor,
} from "@reasoning-router/core";
import { z } from "zod";

const positiveInteger = (name: string, fallback: number) => {
  const message = `${name} must be a positive integer`;
  return z.int(message).min(1, message).default(fallback);
};
const optionalString = (name: string) =>
  z.string(`${name} must be a string`).optional();
const TIMEOUT = "timeoutMs must be a positive integer";
const PROFILE_NAME =
  "reasoning-router: profile names must be nonempty and contain no slashes or whitespace";
const PROFILE_MODEL =
  "reasoning-router: profiles.<name>.model must be a provider/model wrap ref";
const PROFILE_INSTRUCTIONS =
  "reasoning-router: profiles.<name>.instructions must be a nonempty string";

export const profilesOptionsSchema = z
  .record(
    z.string(PROFILE_NAME).regex(/^[^/\s]+$/, PROFILE_NAME),
    z.strictObject(
      {
        model: z
          .string(PROFILE_MODEL)
          .regex(/^[^/\s]+\/[^/\s]+$/, PROFILE_MODEL),
        instructions: z
          .string(PROFILE_INSTRUCTIONS)
          .trim()
          .min(1, PROFILE_INSTRUCTIONS),
      },
      {
        error: (issue) =>
          issue.code === "unrecognized_keys"
            ? `reasoning-router: unknown profile option ${issue.keys.join(", ")}`
            : "reasoning-router: each profile must be an object with model and instructions",
      },
    ),
    "reasoning-router: profiles must be an object",
  )
  .optional();
export type ProfileOptions = NonNullable<
  z.output<typeof profilesOptionsSchema>
>[string];

const pluginOptionsSchema = z.object({
  ...classificationPolicySchema.shape,
  /** `provider` (default `REASONING_ROUTER_CLASSIFIER`, then `jev`) plus that provider's settings. */
  classifier: z
    .looseObject(
      {
        provider: optionalString("classifier.provider"),
        timeoutMs: z.int(TIMEOUT).min(1, TIMEOUT).optional(),
        apiKey: optionalString("classifier.apiKey"),
        baseUrl: optionalString("classifier.baseUrl"),
        accountId: optionalString("classifier.accountId"),
        model: optionalString("classifier.model"),
      },
      "classifier must be an object",
    )
    .prefault({}),
  baseEffort: universalEffort("baseEffort is unsupported").optional(),
  fixedEffort: universalEffort(
    "fixedEffort must be supported by every model",
  ).optional(),
  maxRequestBytes: positiveInteger("maxRequestBytes", 33_554_432),
  maxInFlight: positiveInteger("maxInFlight", 32),
  upstreamHeaderTimeoutMs: positiveInteger("upstreamHeaderTimeoutMs", 10_000),
  upstreamIdleTimeoutMs: positiveInteger("upstreamIdleTimeoutMs", 60_000),
  profiles: profilesOptionsSchema,
  modelProfiles: modelProfilesSchema,
  decisionsLogPath: z
    .string("decisionsLogPath must be an absolute path")
    .optional(),
});

/** Options for the OpenCode V2 plugin runtime. */
export type PluginOptions = z.input<typeof pluginOptionsSchema>;
type PluginConfig = z.output<typeof pluginOptionsSchema>;

/** A local rejection with an HTTP status for the plugin request hook. */
export class PluginRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PluginRequestError";
  }
}

export interface Correlation {
  session: string | null;
  turnId: string | null;
}

/**
 * One routed Responses exchange. After `start` resolves the caller owns it and
 * must settle it with `respond`, `fail`, or `cancel`; the header timeout also
 * settles it when no response ever arrives.
 */
export interface Exchange {
  readonly url: string;
  readonly headers: Headers;
  readonly body: string;
  /** Aborts on caller cancellation, disposal, header timeout, or idle timeout. */
  readonly signal: AbortSignal;
  /** Wrap upstream response bytes for usage observation without buffering. */
  respond(upstream: Response): Response;
  /** Settle a transport failure before response headers. */
  fail(cause: unknown): PluginRequestError;
  /** Settle a caller cancellation before response headers. */
  cancel(): void;
}

export interface PluginRuntime {
  start(
    request: Request,
    correlation: Correlation,
    group?: Provider,
    profile?: { name: string; instructions: string },
  ): Promise<Exchange>;
  dispose(): void;
}

export const SESSION = /^ses_[A-Za-z0-9]{1,128}$/;
export const TURN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const valid = (
  value: string | null | undefined,
  pattern: RegExp,
): string | null => (value && pattern.test(value) ? value : null);
const hash = (value: string | null | undefined): string =>
  createHash("sha256")
    .update(value ?? "")
    .digest("hex");
export const requiredString = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${name} is required`);
  return value;
};
const HTTP_URL =
  "must be an HTTP(S) URL without credentials, query, or fragment";
const checkUpstreamURL = (url: URL, name: string): void => {
  if (
    !/^https?:$/.test(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(`${name} ${HTTP_URL}`);
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(
    upstreamHostname(url),
  );
  if (url.protocol !== "https:" && !loopback)
    throw new Error(`${name} requires HTTPS except for loopback endpoints`);
};

async function boundedBody(
  request: Request,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const declared = request.headers.get("content-length");
  if (
    declared !== null &&
    (!/^\d+$/.test(declared) || Number(declared) > maxBytes)
  )
    throw new RangeError("request_too_large");
  if (request.body === null) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener(
      "abort",
      () => reject(new DOMException("aborted", "AbortError")),
      { once: true },
    ),
  );
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), aborted]);
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) throw new RangeError("request_too_large");
      chunks.push(next.value);
    }
  } finally {
    if (signal.aborted || size > maxBytes)
      await reader.cancel().catch(() => undefined);
  }
  const output = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    output.set(chunk, at);
    at += chunk.byteLength;
  }
  return output;
}

function classifierSelector(
  { classifier, maxRetries, fallbackMode, fallbackEffort }: PluginConfig,
  requireInstructions: boolean,
): EffortSelector {
  const env = process.env;
  const resolved = {
    ...classifier,
    provider: classifier.provider ?? (env.REASONING_ROUTER_CLASSIFIER || "jev"),
    apiKey: classifier.apiKey ?? env.REASONING_ROUTER_CLASSIFIER_API_KEY,
    baseUrl: classifier.baseUrl ?? env.REASONING_ROUTER_CLASSIFIER_BASE_URL,
    accountId:
      classifier.accountId ??
      (env.REASONING_ROUTER_CLASSIFIER_ACCOUNT_ID || undefined),
    model:
      classifier.model ?? (env.REASONING_ROUTER_CLASSIFIER_MODEL || undefined),
  };
  return createConfiguredSelector(resolved, classifierProviders, {
    maxRetries,
    fallbackMode,
    fallbackEffort,
    requiresInstructions: requireInstructions,
  });
}

/** Per-plugin-instance state, validation, classifier selection, rewrite, and usage observation. */
export function createPluginRuntime(options: unknown): PluginRuntime {
  const config = parseConfig(pluginOptionsSchema, options);
  const {
    baseEffort,
    fixedEffort,
    decisionsLogPath,
    maxRequestBytes: maxBytes,
    maxInFlight,
    upstreamHeaderTimeoutMs: headerTimeoutMs,
    upstreamIdleTimeoutMs: idleTimeoutMs,
  } = config;
  const customProfiles = parseModelProfiles(config.modelProfiles);
  validateProfileEfforts(customProfiles, [
    ["baseEffort", baseEffort],
    ["fixedEffort", fixedEffort],
    ["fallbackEffort", config.fallbackEffort],
  ]);
  const models: readonly ModelProfile[] = [...MODELS, ...customProfiles];
  const hasProfiles =
    config.profiles !== undefined && Object.keys(config.profiles).length > 0;
  const selectEffort: EffortSelector =
    fixedEffort === undefined
      ? classifierSelector(config, hasProfiles)
      : async ({ profile }) => ({
          effort: fixedEffort,
          ...(profile === undefined ? {} : { profile }),
          classifierLatencyMs: 0,
          fallback: null,
        });
  const onEvidence =
    decisionsLogPath === undefined
      ? undefined
      : createDecisionLogger(decisionsLogPath);
  const router = new ResponsesRouter({
    baseEffort,
    selectEffort,
    onEvidence,
    models,
  });
  // Each open exchange's controller maps to its incoming request. Undici follows a
  // Request's init signal through a weak reference, and the host drops the original
  // request once the hook replaces it, so holding it here keeps session
  // cancellation reaching `request.signal` until the exchange settles.
  const controllers = new Map<AbortController, Request>();
  // Disposal settles every open exchange: V2 never sees a response for an aborted fetch.
  const abandons = new Set<() => void>();
  let inFlight = 0;
  let disposed = false;

  async function start(
    request: Request,
    correlation: Correlation,
    group?: Provider,
    profile?: { name: string; instructions: string },
  ): Promise<Exchange> {
    if (disposed)
      throw new PluginRequestError(
        503,
        "unavailable",
        "reasoning-router plugin is disposed",
      );
    const url = new URL(request.url);
    const provider: Provider | null = url.pathname.endsWith("/responses")
      ? "openai"
      : url.pathname.endsWith("/messages")
        ? "anthropic"
        : null;
    if (provider === null || request.method !== "POST")
      throw new PluginRequestError(
        400,
        "invalid_request",
        "reasoning-router supports POST /v1/responses or /v1/messages only",
      );
    if (group !== undefined && provider !== group)
      throw new PluginRequestError(
        400,
        "invalid_request",
        `alias requires ${group === "openai" ? "/responses" : "/messages"}`,
      );
    try {
      checkUpstreamURL(new URL(url.origin), "upstream URL");
    } catch (cause) {
      throw new PluginRequestError(
        400,
        "invalid_request",
        cause instanceof Error ? cause.message : String(cause),
      );
    }
    if (inFlight >= maxInFlight)
      throw new PluginRequestError(503, "overloaded", "router overloaded");
    inFlight += 1;
    const controller = new AbortController();
    controllers.set(controller, request);
    const signal = AbortSignal.any([request.signal, controller.signal]);
    let releaseDone = false;
    let prepared: PreparedRequest | null = null;
    let handedOff = false;
    let timedOut = false;
    let responded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = (): void => {
      if (!releaseDone) {
        releaseDone = true;
        clearTimeout(timer);
        controllers.delete(controller);
        abandons.delete(abandon);
        inFlight -= 1;
      }
    };
    const discard = (outcome: string): void =>
      prepared?.finish(outcome, 0, false);
    const abandon = (): void => {
      discard("failed");
      release();
    };
    abandons.add(abandon);
    const settle = (outcome: string): void => {
      if (!responded) {
        discard(outcome);
        release();
      }
    };
    try {
      let body: unknown;
      try {
        body = JSON.parse(
          new TextDecoder().decode(
            await boundedBody(request, maxBytes, signal),
          ),
        );
      } catch (cause) {
        if (cause instanceof RangeError)
          throw new PluginRequestError(
            413,
            "request_too_large",
            "request_too_large",
          );
        if (signal.aborted)
          throw new PluginRequestError(499, "cancelled", "request cancelled");
        throw new PluginRequestError(
          400,
          "invalid_request",
          "request body must be valid JSON",
        );
      }
      // Validate before reading optional fields or calling the classifier.
      const model = resolveModel(body, models);
      const record = validateRequest(body, model, provider);
      const credential =
        provider === "anthropic"
          ? (request.headers.get("x-api-key") ??
            request.headers.get("authorization"))
          : request.headers.get("authorization");
      const wire = wireFor(provider);
      const headers = buildPluginUpstreamRequestHeaders(request.headers, "");
      // OpenAI headers stay as before; only Anthropic requests drop OpenAI-only headers.
      if (provider === "anthropic") {
        for (const name of [...headers.keys()])
          if (name.startsWith("openai-")) headers.delete(name);
        headers.set(
          "anthropic-version",
          anthropicVersion(headers.get("anthropic-version")),
        );
        headers.set(
          "anthropic-beta",
          mergeAnthropicBeta(headers.get("anthropic-beta")),
        );
      }
      const lineageKey = wire.lineageKey(record);
      const { session, turnId } = correlation;
      prepared = await router.prepare(body, {
        provider,
        signal,
        session,
        turnId,
        cacheScope: hash(credential),
        ...(profile === undefined ? {} : { profile }),
        scope:
          session || lineageKey
            ? [
                `${url.origin}${url.pathname.replace(/\/(responses|messages)$/, "")}`,
                model.id,
                baseEffort ?? model.defaultBaseEffort,
                hash(credential),
                session ?? "",
                lineageKey ?? "",
                ...wire.scopeParts(record),
                ...(provider === "anthropic"
                  ? [
                      headers.get("anthropic-beta"),
                      headers.get("anthropic-version"),
                    ]
                  : []),
              ]
            : null,
      });
      if (prepared === null)
        throw new PluginRequestError(499, "cancelled", "request cancelled");
      const encoded = JSON.stringify(prepared.body);
      headers.set("content-length", String(Buffer.byteLength(encoded)));
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        settle("failed");
      }, headerTimeoutMs);
      const exchange: Exchange = {
        url: request.url,
        headers,
        body: encoded,
        signal,
        respond(upstream) {
          clearTimeout(timer);
          if (responded) throw new Error("exchange already responded");
          if (releaseDone) {
            // Headers arrived after the deadline or disposal already settled this exchange.
            void upstream.body?.cancel().catch(() => undefined);
            throw timedOut
              ? new PluginRequestError(
                  504,
                  "upstream_timeout",
                  "upstream_timeout",
                )
              : disposed
                ? new PluginRequestError(
                    503,
                    "unavailable",
                    "reasoning-router plugin is disposed",
                  )
                : new PluginRequestError(499, "cancelled", "request cancelled");
          }
          responded = true;
          const current = prepared!;
          const observer = new UsageObserver(
            (upstream.headers.get("content-type") ?? "").includes(
              "text/event-stream",
            ),
            provider,
          );
          if (upstream.body === null) {
            current.finish("completed", upstream.status, false);
            release();
            return new Response(null, {
              status: upstream.status,
              headers: pickFetchResponseHeaders(upstream.headers),
            });
          }
          const reader = upstream.body.getReader();
          // A read pending at cancellation settles (done or aborted) after it; cancel() records the outcome.
          let cancelled = false;
          const stream = new ReadableStream<Uint8Array>({
            async pull(output) {
              const idle = setTimeout(() => controller.abort(), idleTimeoutMs);
              try {
                const next = await reader.read();
                if (cancelled) return;
                if (next.done) {
                  observer.finish();
                  current.finish(
                    "completed",
                    upstream.status,
                    observer.completed,
                    observer.usage,
                  );
                  output.close();
                  release();
                } else {
                  observer.push(next.value);
                  output.enqueue(next.value);
                }
              } catch (cause) {
                if (cancelled) return;
                current.finish("failed", 0, false);
                output.error(cause);
                release();
              } finally {
                clearTimeout(idle);
              }
            },
            // OpenCode V2 cancels the body once it parses `response.completed`,
            // before EOF. A terminal event already forwarded still completes.
            async cancel() {
              cancelled = true;
              controller.abort();
              try {
                await reader.cancel();
              } finally {
                if (observer.completed)
                  current.finish(
                    "completed",
                    upstream.status,
                    true,
                    observer.usage,
                  );
                else current.finish("cancelled", 0, false);
                release();
              }
            },
          });
          return new Response(stream, {
            status: upstream.status,
            statusText: upstream.statusText,
            headers: pickFetchResponseHeaders(upstream.headers),
          });
        },
        fail() {
          settle("failed");
          if (timedOut)
            return new PluginRequestError(
              504,
              "upstream_timeout",
              "upstream_timeout",
            );
          if (signal.aborted)
            return new PluginRequestError(
              499,
              "cancelled",
              "request cancelled",
            );
          return new PluginRequestError(
            502,
            "upstream_unavailable",
            "upstream_unavailable",
          );
        },
        cancel() {
          settle("cancelled");
        },
      };
      handedOff = true;
      return exchange;
    } catch (cause) {
      discard("failed");
      if (cause instanceof PluginRequestError) throw cause;
      if (cause instanceof Error && cause.message === "classification_failed")
        throw new PluginRequestError(
          502,
          "classification_failed",
          "classification_failed",
        );
      if (cause instanceof UnsupportedInputError)
        throw new PluginRequestError(400, "invalid_request", cause.message);
      if (signal.aborted)
        throw new PluginRequestError(499, "cancelled", "request cancelled");
      throw new PluginRequestError(
        502,
        "upstream_unavailable",
        "upstream_unavailable",
      );
    } finally {
      if (!handedOff) {
        discard("failed");
        release();
      }
    }
  }

  return {
    start,
    dispose() {
      disposed = true;
      for (const controller of controllers.keys()) controller.abort();
      for (const abandon of [...abandons]) abandon();
      router.reset();
    },
  };
}
