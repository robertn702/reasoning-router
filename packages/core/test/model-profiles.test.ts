import { describe, expect, it } from "vitest";

import {
  parseModelProfiles,
  validateProfileEfforts,
} from "../src/model-profiles.js";
import { MODELS } from "../src/models.js";
import { resolveModel } from "../src/wire.js";

const fable = {
  provider: "anthropic",
  name: "Claude Fable 5.2",
  supportedEfforts: ["low", "medium", "high", "xhigh", "max"],
  defaultBaseEffort: "high",
};

describe("configured model profiles", () => {
  it("parses frozen custom profiles and resolves them when passed", () => {
    const [profile] = parseModelProfiles({ "claude-fable-5-2": fable });
    expect(profile).toMatchObject({
      id: "claude-fable-5-2",
      provider: "anthropic",
      name: "Claude Fable 5.2",
      supportedEfforts: ["low", "medium", "high", "xhigh", "max"],
      defaultBaseEffort: "high",
      supportsConfigurationUpdate: true,
    });
    expect(Object.isFrozen(profile)).toBe(true);
    expect(Object.isFrozen(profile!.supportedEfforts)).toBe(true);
    expect(parseModelProfiles({ "claude-fable-5-2": fable })[0]!.name).toBe(
      "Claude Fable 5.2",
    );
    expect(
      parseModelProfiles({
        "claude-fable-5-2": { ...fable, name: undefined },
      })[0]!.name,
    ).toBe("claude-fable-5-2");
    expect(() => resolveModel({ model: "claude-fable-5-2" })).toThrow(
      "exact registered model",
    );
    expect(
      resolveModel({ model: "claude-fable-5-2" }, [
        ...MODELS,
        ...parseModelProfiles({ "claude-fable-5-2": fable }),
      ]),
    ).toMatchObject({ id: "claude-fable-5-2", provider: "anthropic" });
  });

  it("rejects invalid custom profiles and built-in collisions", () => {
    for (const [value, message] of [
      [null, "modelProfiles must be an object"] as const,
      [
        { "bad/id": fable },
        "modelProfiles IDs must be nonempty and contain no slashes or whitespace",
      ] as const,
      [
        { "claude-fable-5-2": { ...fable, provider: "google" } },
        "provider must be openai or anthropic",
      ] as const,
      [
        { "claude-fable-5-2": { ...fable, supportedEfforts: [] } },
        "supportedEfforts must not be empty",
      ] as const,
      [
        {
          "claude-fable-5-2": {
            ...fable,
            supportedEfforts: ["high", "high"],
          },
        },
        "supportedEfforts must not repeat efforts",
      ] as const,
      [
        { "claude-fable-5-2": { ...fable, supportedEfforts: ["low"] } },
        "defaultBaseEffort must be included in supportedEfforts",
      ] as const,
      [
        { "gpt-6-astra": fable },
        "modelProfiles.gpt-6-astra conflicts with a registered model",
      ] as const,
      [
        { "claude-fable-5-2": { ...fable, extra: true } },
        "unknown modelProfiles option extra",
      ] as const,
      [
        { "claude-fable-5-2": { ...fable, name: " " } },
        "name must be a nonempty string",
      ] as const,
    ] as const)
      expect(() => parseModelProfiles(value)).toThrow(message);
  });

  it("rejects policy efforts unsupported by a custom profile", () => {
    const profiles = parseModelProfiles({
      "claude-fable-5-2": {
        ...fable,
        supportedEfforts: ["low", "medium", "max"],
        defaultBaseEffort: "medium",
      },
    });
    expect(() =>
      validateProfileEfforts(profiles, [
        ["baseEffort", "medium"],
        ["fallbackEffort", "high"],
      ]),
    ).toThrow(
      "model profile claude-fable-5-2 does not support fallbackEffort high",
    );
  });
});
