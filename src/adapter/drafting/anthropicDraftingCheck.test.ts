import { describe, expect, it, vi } from "vitest";

import { AnthropicDraftingModel } from "./anthropicDraftingModel";

const draftItems = [
  {
    category: "requirement",
    content: "Keep the existing authentication method",
    citations: [],
    effortDays: null,
  },
  {
    category: "requirement",
    content: "Remove the existing authentication method",
    citations: [],
    effortDays: null,
  },
];

function sessionWithCheckReply(reply: string) {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "submit",
            name: "submit_draft",
            input: { items: draftItems },
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        stop_reason: "end_turn",
        content: [{ type: "text", text: reply }],
      }),
    );
  return new AnthropicDraftingModel("fake-key", fetch).startSession({
    model: "claude-test",
    title: "Authentication",
    body: "Keep the existing authentication method.",
    systemLabel: null,
  });
}

describe("Anthropic draft contradiction check", () => {
  it("drops contradicting items and keeps the remaining items", async () => {
    const session = sessionWithCheckReply(
      JSON.stringify({ contradicting: [1], supported: [] }),
    );
    await expect(session.nextStep([])).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "Keep the existing authentication method",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
      ],
    });
  });

  it("rejects an unusable check reply", async () => {
    const session = sessionWithCheckReply("not a check reply");
    await expect(session.nextStep([])).rejects.toThrow("invalid draft check");
  });

  it("rejects a draft when every item contradicts the request", async () => {
    const session = sessionWithCheckReply(
      JSON.stringify({ contradicting: [0, 1], supported: [] }),
    );
    await expect(session.nextStep([])).rejects.toThrow(
      "no item consistent with the request",
    );
  });
});
