import type { ClassifierProvider } from "@reasoning-router/core";
import { clefClassifierProvider } from "./clef.js";
import { clmClassifierProvider } from "./clm.js";
import { geminiDecisionClassifierProvider } from "./gemini-decision.js";
import { jevClassifierProvider } from "./jev.js";
import { kevClassifierProvider } from "./kev.js";
import { layaClassifierProvider } from "./laya.js";
import { liquidClassifierProvider } from "./liquid.js";
import { microsoftDecisionClassifierProvider } from "./microsoft-decision.js";
import { openAIDecisionsClassifierProvider } from "./openai-decisions.js";
import { openRouterClassifierProvider } from "./openrouter.js";
import { sglangClassifierProvider } from "./sglang.js";
import { vercelClassifierProvider } from "./vercel.js";

export {
  type ClefConnection,
  clefClassifierProvider,
  createClefTransport,
  resolveClefConnection,
} from "./clef.js";
export {
  type ClmConnection,
  clmClassifierProvider,
  createClmTransport,
  resolveClmConnection,
} from "./clm.js";
export { loadClassifierConfig } from "./env.js";
export {
  createGeminiDecisionTransport,
  type GeminiDecisionConnection,
  geminiDecisionClassifierProvider,
  resolveGeminiDecisionConnection,
} from "./gemini-decision.js";
export {
  createJevClassifier,
  createJevTransport,
  type JevClassifierOptions,
  type JevConnection,
  jevClassifierProvider,
  resolveJevConnection,
} from "./jev.js";
export {
  createKevTransport,
  type KevConnection,
  kevClassifierProvider,
  resolveKevConnection,
} from "./kev.js";
export {
  createLayaTransport,
  type LayaConnection,
  layaClassifierProvider,
  resolveLayaConnection,
} from "./laya.js";
export {
  createLiquidTransport,
  type LiquidConnection,
  liquidClassifierProvider,
  resolveLiquidConnection,
} from "./liquid.js";
export {
  createMicrosoftDecisionTransport,
  type MicrosoftDecisionConnection,
  microsoftDecisionClassifierProvider,
  resolveMicrosoftDecisionConnection,
} from "./microsoft-decision.js";
export {
  createOpenAIDecisionsTransport,
  type OpenAIDecisionsConnection,
  openAIDecisionsClassifierProvider,
  resolveOpenAIDecisionsConnection,
} from "./openai-decisions.js";
export {
  createOpenRouterTransport,
  type OpenRouterConnection,
  openRouterClassifierProvider,
  resolveOpenRouterConnection,
} from "./openrouter.js";
export {
  createSglangTransport,
  resolveSglangConnection,
  type SglangConnection,
  sglangClassifierProvider,
} from "./sglang.js";
export { ClassifierRequestError, type Fetch } from "./systemone.js";
export {
  createVercelTransport,
  resolveVercelConnection,
  type VercelConnection,
  vercelClassifierProvider,
} from "./vercel.js";

/** Every bundled classifier, for `createConfiguredSelector`. */
export const classifierProviders: readonly ClassifierProvider[] = [
  jevClassifierProvider,
  clefClassifierProvider,
  layaClassifierProvider,
  kevClassifierProvider,
  openAIDecisionsClassifierProvider,
  clmClassifierProvider,
  microsoftDecisionClassifierProvider,
  liquidClassifierProvider,
  sglangClassifierProvider,
  geminiDecisionClassifierProvider,
  vercelClassifierProvider,
  openRouterClassifierProvider,
];
