import { describe, expect, it } from "vitest";

import { UnconfiguredDraftingModel } from "./unconfiguredDraftingModel";

describe("UnconfiguredDraftingModel", () => {
  it("rejects a session step with the missing key error", async () => {
    const session = new UnconfiguredDraftingModel().startSession(
      {
        model: "unused",
        title: "title",
        body: "body",
        systemLabel: null,
      },
      async () => [],
    );

    await expect(session.nextStep([])).rejects.toThrow(
      "ANTHROPIC_API_KEY is not configured",
    );
  });
});
