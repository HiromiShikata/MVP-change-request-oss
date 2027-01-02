import { describe, expect, it } from "vitest";

import { AnthropicDraftingModel } from "../adapter/drafting/anthropicDraftingModel";
import { UnconfiguredDraftingModel } from "../adapter/drafting/unconfiguredDraftingModel";
import { WorkersAiDraftingModel } from "../adapter/drafting/workersAiDraftingModel";
import { draftingModelOf } from "./index";

const ai = { run: async () => ({ response: "{}" }) };
const baseEnv = {
  DB: {} as D1Database,
  FILES: {} as R2Bucket,
  DRAFT_QUEUE: {} as Queue,
};

describe("draftingModelOf", () => {
  it.each([
    {
      name: "uses Workers AI when explicitly selected",
      env: { ...baseEnv, AI: ai, DRAFTING_PROVIDER: "workers-ai" },
      expected: WorkersAiDraftingModel,
    },
    {
      name: "uses Anthropic when a key is configured by default",
      env: { ...baseEnv, AI: ai, ANTHROPIC_API_KEY: "key" },
      expected: AnthropicDraftingModel,
    },
    {
      name: "uses Anthropic when a key is configured for another provider value",
      env: {
        ...baseEnv,
        AI: ai,
        DRAFTING_PROVIDER: "other",
        ANTHROPIC_API_KEY: "key",
      },
      expected: AnthropicDraftingModel,
    },
    {
      name: "uses the unconfigured model without a key",
      env: { ...baseEnv, AI: ai },
      expected: UnconfiguredDraftingModel,
    },
    {
      name: "does not silently fall back to Workers AI without a key",
      env: { ...baseEnv, AI: ai, DRAFTING_PROVIDER: "anthropic" },
      expected: UnconfiguredDraftingModel,
    },
  ])("$name", ({ env, expected }) => {
    expect(draftingModelOf(env)).toBeInstanceOf(expected);
  });
});
