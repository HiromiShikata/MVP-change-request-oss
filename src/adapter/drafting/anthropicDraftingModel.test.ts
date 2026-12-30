import { describe, expect, it, vi } from "vitest";

import { AnthropicDraftingModel } from "./anthropicDraftingModel";

describe("AnthropicDraftingModel", () => {
  it("sends strict tools and maps search and submit tool calls", async () => {
    const calls: Request[] = [];
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        const requestNumber = calls.length;
        if (requestNumber === 1) {
          return Response.json({
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "search-call",
                name: "search_document_sections",
                input: { query: "二文字" },
              },
            ],
          });
        }
        return Response.json({
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "submit-call",
              name: "submit_draft",
              input: {
                items: [
                  {
                    category: "requirement",
                    content: "要件",
                    sectionIds: ["section-a"],
                    effortDays: null,
                  },
                ],
              },
            },
          ],
        });
      },
    );
    const model = new AnthropicDraftingModel("fake-anthropic-key", fetch);
    const session = model.startSession({
      model: "claude-test",
      title: "依頼",
      body: "本文",
      systemLabel: null,
    });
    const search = await session.nextStep([]);
    expect(search).toEqual({
      kind: "search",
      searches: [{ callId: "search-call", query: "二文字" }],
    });
    const submit = await session.nextStep([
      { callId: "search-call", sections: [] },
    ]);
    expect(submit).toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "要件",
          sectionIds: ["section-a"],
          quotes: {},
          effortDays: null,
        },
      ],
    });
    const body = JSON.parse(await calls[0].text()) as Record<string, unknown>;
    expect(body).toMatchObject({
      model: "claude-test",
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      tool_choice: { type: "auto" },
      fallbacks: "default",
    });
    expect(body).toMatchObject({
      max_tokens: 16000,
      thinking: { type: "adaptive" },
    });
    expect(body.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "search_document_sections",
          input_schema: expect.objectContaining({
            additionalProperties: false,
          }),
        }),
        expect.objectContaining({
          name: "submit_draft",
          input_schema: expect.objectContaining({
            additionalProperties: false,
          }),
        }),
      ]),
    );
    expect(calls[0].headers.get("x-api-key")).toBe("fake-anthropic-key");
    expect(calls[0].headers.get("anthropic-version")).toBeTruthy();
    expect(body.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "search_document_sections",
          strict: true,
        }),
        expect.objectContaining({ name: "submit_draft", strict: true }),
      ]),
    );
    expect(calls[0].headers.get("anthropic-beta")).toContain(
      "server-side-fallback-2026-07-01",
    );
  });

  it("preserves assistant blocks and sends all tool results in one user message", async () => {
    const calls: Request[] = [];
    const assistant = { type: "text", text: "searching" };
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        if (calls.length === 1) {
          return Response.json({
            stop_reason: "tool_use",
            content: [
              assistant,
              {
                type: "tool_use",
                id: "a",
                name: "search_document_sections",
                input: { query: "一" },
              },
              {
                type: "tool_use",
                id: "b",
                name: "search_document_sections",
                input: { query: "三文字" },
              },
            ],
          });
        }
        return Response.json({
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "s",
              name: "submit_draft",
              input: { items: [] },
            },
          ],
        });
      },
    );
    const model = new AnthropicDraftingModel("fake-key", fetch);
    const session = model.startSession({
      model: "claude-test",
      title: "title",
      body: "body",
      systemLabel: "system",
    });
    await session.nextStep([]);
    await session.nextStep([
      { callId: "a", sections: [] },
      { callId: "b", sections: [] },
    ]);
    const secondBody = JSON.parse(await calls[1].text()) as {
      messages: { role: string; content: unknown }[];
    };
    expect(secondBody.messages.at(-2)).toEqual({
      role: "assistant",
      content: [assistant, expect.anything(), expect.anything()],
    });
    expect(secondBody.messages.at(-1)).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "[]" },
        { type: "tool_result", tool_use_id: "b", content: "[]" },
      ],
    });
  });

  it("throws for non-tool stops and invalid tool input", async () => {
    const stopFetch = vi.fn(async () =>
      Response.json({ stop_reason: "end_turn", content: [] }),
    );
    const stopSession = new AnthropicDraftingModel(
      "fake-key",
      stopFetch,
    ).startSession({ model: "m", title: "t", body: "b", systemLabel: null });
    await expect(stopSession.nextStep([])).rejects.toThrow();
    const invalidFetch = vi.fn(async () =>
      Response.json({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "x",
            name: "submit_draft",
            input: { items: [{ category: "unknown" }] },
          },
        ],
      }),
    );
    const invalidSession = new AnthropicDraftingModel(
      "fake-key",
      invalidFetch,
    ).startSession({ model: "m", title: "t", body: "b", systemLabel: null });
    await expect(invalidSession.nextStep([])).rejects.toThrow();

    const invalidSearchFetch = vi.fn(async () =>
      Response.json({
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "x",
            name: "search_document_sections",
            input: { query: 42 },
          },
        ],
      }),
    );
    const invalidSearchSession = new AnthropicDraftingModel(
      "fake-key",
      invalidSearchFetch,
    ).startSession({ model: "m", title: "t", body: "b", systemLabel: null });
    await expect(invalidSearchSession.nextStep([])).rejects.toThrow();
  });
});
