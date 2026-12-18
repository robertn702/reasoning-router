import {
  type Classifier,
  type ClassifierProvider,
  parseConfig,
} from "@reasoning-router/core";
import { z } from "zod";
import { createSystemOneClassifier, type Fetch } from "./systemone.js";

export interface HostedConnection {
  apiKey: string;
  model: string;
}

/** A gateway owns its destination. Only the gateway checks model availability. */
export function createHostedPreset(name: string, label: string, url: string) {
  const keyRequired = `classifier.apiKey is required for ${label} classification`;
  const modelRequired = `classifier.model is required for ${label} classification`;
  const schema = z.object({
    apiKey: z.string(keyRequired).trim().min(1, keyRequired),
    model: z.string(modelRequired).trim().min(1, modelRequired),
    baseUrl: z
      .never(`classifier.baseUrl is not supported by ${label}`)
      .optional(),
  });
  const resolve = (
    config: Readonly<Record<string, unknown>>,
  ): HostedConnection => parseConfig(schema, config);
  const createTransport = ({
    apiKey,
    model,
    fetch,
  }: HostedConnection & { fetch?: Fetch }): Classifier =>
    createSystemOneClassifier({ name, url, apiKey, model, fetch });
  const provider: ClassifierProvider = {
    name,
    create: (config) => createTransport(resolve(config)),
  };
  return { resolve, createTransport, provider };
}
