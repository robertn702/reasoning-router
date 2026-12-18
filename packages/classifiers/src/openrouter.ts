import { createHostedPreset, type HostedConnection } from "./hosted.js";

const openRouter = createHostedPreset(
  "openrouter",
  "OpenRouter",
  "https://openrouter.ai/api/v1/decisions",
);

export type OpenRouterConnection = HostedConnection;
export const resolveOpenRouterConnection = openRouter.resolve;
export const createOpenRouterTransport = openRouter.createTransport;
export const openRouterClassifierProvider = openRouter.provider;
