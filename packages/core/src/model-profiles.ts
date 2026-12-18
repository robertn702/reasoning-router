import { z } from "zod";

import { parseConfig } from "./config.js";
import {
  EFFORTS,
  type Effort,
  MODELS,
  type ModelProfile,
  supportsEffort,
} from "./models.js";

const ID =
  "reasoning-router: modelProfiles IDs must be nonempty and contain no slashes or whitespace";
const PROFILE =
  "reasoning-router: each modelProfiles entry must be an object with provider, supportedEfforts, defaultBaseEffort, and optional name";
const EFFORT =
  "reasoning-router: modelProfiles efforts must be one of none, low, medium, high, xhigh, max";

const modelProfilesRecordSchema = z
  .record(
    z.string(),
    z.strictObject(
      {
        provider: z.enum(
          ["openai", "anthropic"],
          "reasoning-router: modelProfiles provider must be openai or anthropic",
        ),
        name: z
          .string("reasoning-router: modelProfiles name must be a string")
          .trim()
          .min(
            1,
            "reasoning-router: modelProfiles name must be a nonempty string",
          )
          .optional(),
        supportedEfforts: z
          .array(z.enum(EFFORTS, EFFORT), {
            error:
              "reasoning-router: modelProfiles supportedEfforts must be an array",
          })
          .min(
            1,
            "reasoning-router: modelProfiles supportedEfforts must not be empty",
          )
          .refine(
            (efforts) => new Set(efforts).size === efforts.length,
            "reasoning-router: modelProfiles supportedEfforts must not repeat efforts",
          ),
        defaultBaseEffort: z.enum(EFFORTS, EFFORT),
      },
      {
        error: (issue) =>
          issue.code === "unrecognized_keys"
            ? `reasoning-router: unknown modelProfiles option ${issue.keys.join(", ")}`
            : PROFILE,
      },
    ),
  )
  .superRefine((profiles, ctx) => {
    for (const [id, profile] of Object.entries(profiles)) {
      if (!/^[^/\s]+$/.test(id))
        ctx.addIssue({
          code: "custom",
          message: ID,
        });
      if (MODELS.some((model) => model.id === id))
        ctx.addIssue({
          code: "custom",
          message: `reasoning-router: modelProfiles.${id} conflicts with a registered model`,
        });
      if (!profile.supportedEfforts.includes(profile.defaultBaseEffort))
        ctx.addIssue({
          code: "custom",
          message: `reasoning-router: modelProfiles.${id}.defaultBaseEffort must be included in supportedEfforts`,
        });
    }
  });

export const modelProfilesSchema = z.preprocess((value, ctx) => {
  if (
    value !== undefined &&
    (typeof value !== "object" || value === null || Array.isArray(value))
  ) {
    ctx.addIssue("reasoning-router: modelProfiles must be an object");
    return z.NEVER;
  }
  return value;
}, modelProfilesRecordSchema.optional());

export type ModelProfilesOptions = NonNullable<
  z.output<typeof modelProfilesSchema>
>;

/** Parses configured model profiles into frozen core profiles. */
export function parseModelProfiles(value: unknown): readonly ModelProfile[] {
  const profiles = parseConfig(modelProfilesSchema, value) ?? {};
  return Object.entries(profiles).map(([id, profile]) => {
    const parsed: ModelProfile = {
      id,
      name: profile.name ?? id,
      provider: profile.provider,
      supportedEfforts: Object.freeze([...profile.supportedEfforts]),
      defaultBaseEffort: profile.defaultBaseEffort,
      supportsConfigurationUpdate: true,
    };
    return Object.freeze(parsed);
  });
}

/** Rejects policy efforts that a configured profile does not support. */
export function validateProfileEfforts(
  models: readonly ModelProfile[],
  efforts: ReadonlyArray<[string, Effort | undefined]>,
): void {
  for (const model of models) {
    for (const [name, effort] of efforts) {
      if (effort !== undefined && !supportsEffort(model, effort))
        throw new Error(
          `reasoning-router: model profile ${model.id} does not support ${name} ${effort}`,
        );
    }
  }
}
