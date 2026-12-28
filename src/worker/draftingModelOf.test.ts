import { describe, expect, it } from "vitest";
import { AnthropicDraftingModel } from "../adapter/drafting/anthropicDraftingModel";
import { WorkersAiDraftingModel } from "../adapter/drafting/workersAiDraftingModel";
import { draftingModelOf } from "./index";

const ai = { run: async () => ({ response: "{}" }) };
const baseEnv = {
  DB: {} as D1Database,
  FILES: {} as R2Bucket,
  DRAFT_QUEUE: {} as Queue,
};

describe("draftingModelOf", () => {
  it("chooses the drafting provider from the Worker configuration", () => {
    const cases = [
      {
        name: "defaults to Workers AI",
        env: { ...baseEnv, AI: ai },
        expected: WorkersAiDraftingModel,
      },
      {
        name: "uses Anthropic only when configured and keyed",
        env: {
          ...baseEnv,
          AI: ai,
          DRAFTING_PROVIDER: "anthropic",
          ANTHROPIC_API_KEY: "key",
        },
        expected: AnthropicDraftingModel,
      },
      {
        name: "stays on Workers AI when Anthropic has no key",
        env: { ...baseEnv, AI: ai, DRAFTING_PROVIDER: "anthropic" },
        expected: WorkersAiDraftingModel,
      },
    ];
    for (const item of cases) {
      expect({
        name: item.name,
        isExpected: draftingModelOf(item.env) instanceof item.expected,
      }).toEqual({ name: item.name, isExpected: true });
    }
  });
});
