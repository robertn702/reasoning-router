import { createHostedPreset, type HostedConnection } from "./hosted.js";

const vercel = createHostedPreset(
  "vercel",
  "Vercel AI Gateway",
  "https://ai-gateway.vercel.sh/typesafe/v1/systemone",
);

export type VercelConnection = HostedConnection;
export const resolveVercelConnection = vercel.resolve;
export const createVercelTransport = vercel.createTransport;
export const vercelClassifierProvider = vercel.provider;
