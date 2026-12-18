import {
  type ClassificationPolicyOptions,
  type Classifier,
  type ClassifierConfig,
  type ClassifierProvider,
  createClassifierSelector,
  type EffortSelector,
  parseConfig,
} from "@reasoning-router/core";
import { z } from "zod";
import { createSystemOneClassifier, type Fetch } from "./systemone.js";

export interface JevConnection {
  apiKey: string;
  baseURL: string;
  model: string;
}

const TYPESAFE = "https://api.typesafe.ai";
/** The default Jev model for each supported endpoint. */
const JEV_MODELS = new Map([
  [TYPESAFE, "jev-latest"],
  ["https://ai-gateway.vercel.sh/typesafe", "typesafe-ai/jev"],
]);
const API_KEY_REQUIRED = "classifier.apiKey is required for Jev classification";
const INVALID_URL = "classifier.baseUrl must be a valid HTTPS URL";
const INVALID_MODEL = "classifier.model must match the configured Jev endpoint";

const jevConnectionSchema = z
  .object({
    apiKey: z.string(API_KEY_REQUIRED).trim().min(1, API_KEY_REQUIRED),
    baseUrl: z
      .string(INVALID_URL)
      .default(TYPESAFE)
      .transform((raw, ctx) => {
        let url: URL;
        try {
          url = new URL(raw);
        } catch {
          ctx.addIssue(INVALID_URL);
          return z.NEVER;
        }
        if (
          url.protocol !== "https:" ||
          !url.hostname ||
          url.username ||
          url.password ||
          url.search ||
          url.hash
        ) {
          ctx.addIssue(
            "classifier.baseUrl must be an HTTPS URL without credentials, query, or fragment",
          );
          return z.NEVER;
        }
        const baseURL = url.href.replace(/\/$/, "");
        const model = JEV_MODELS.get(baseURL);
        if (model === undefined) {
          ctx.addIssue(
            "classifier.baseUrl supports only the TypeSafe direct and Vercel TypeSafe-compatible endpoints",
          );
          return z.NEVER;
        }
        return { baseURL, model };
      }),
    model: z.string(INVALID_MODEL).optional(),
  })
  .transform(({ apiKey, baseUrl, model }, ctx): JevConnection => {
    if (model === undefined || model === baseUrl.model)
      return { apiKey, ...baseUrl };
    if (baseUrl.baseURL === TYPESAFE && /^jev-\d+\.\d+\.\d+$/.test(model))
      return { apiKey, baseURL: TYPESAFE, model };
    ctx.addIssue(INVALID_MODEL);
    return z.NEVER;
  });

/** Validates a Jev key and endpoint, and selects the Jev model that endpoint serves. */
export function resolveJevConnection(
  config: Readonly<Record<string, unknown>>,
): JevConnection {
  return parseConfig(jevConnectionSchema, config);
}

/** The Jev `POST /v1/systemone` transport. */
export function createJevTransport(
  connection: JevConnection & { fetch?: Fetch },
): Classifier {
  return createSystemOneClassifier({
    name: "jev",
    url: `${connection.baseURL}/v1/systemone`,
    apiKey: connection.apiKey,
    model: connection.model,
    fetch: connection.fetch,
  });
}

export interface JevClassifierOptions
  extends ClassificationPolicyOptions,
    JevConnection {
  timeoutMs: number;
  fetch?: Fetch;
  cacheEntries?: number;
  cacheTtlMs?: number;
}

export function createJevClassifier(options: JevClassifierOptions): {
  select: EffortSelector;
} {
  return {
    select: createClassifierSelector({
      ...options,
      classifier: createJevTransport(options),
    }),
  };
}

/**
 * Selected by `classifier: { provider: "jev", apiKey, baseUrl, model, timeoutMs }`.
 * Direct TypeSafe also accepts an explicit Jev version.
 */
export const jevClassifierProvider: ClassifierProvider = {
  name: "jev",
  create(config: ClassifierConfig): Classifier {
    return createJevTransport(resolveJevConnection(config));
  },
};
