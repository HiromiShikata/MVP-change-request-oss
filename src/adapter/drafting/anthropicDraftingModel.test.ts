import { describe, expect, it, vi } from "vitest";

import { AnthropicDraftingModel } from "./anthropicDraftingModel";

const noSectionSearch = async () => [];

const request = {
  model: "claude-test",
  title: "請求書の宛名を変更",
  body: "宛名を修正してください",
  systemLabel: null,
};

function toolResponse(id: string, name: string, input: unknown) {
  return Response.json({
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id, name, input }],
  });
}

function validSubmitResponse() {
  return toolResponse("submit", "submit_draft", {
    items: [
      {
        category: "requirement",
        content: "宛名を修正する",
        citations: [],
        effortDays: null,
      },
    ],
  });
}

describe("AnthropicDraftingModel", () => {
  it("searches first and saves only verbatim citations from returned sections", async () => {
    const section = {
      id: "section-a",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The invoice address is displayed on the invoice.",
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        toolResponse("search", "search_document_sections", {
          query: "invoice address",
        }),
      )
      .mockResolvedValueOnce(
        toolResponse("submit", "submit_draft", {
          items: [
            {
              category: "requirement",
              content: "宛名を修正する",
              citations: [
                { sectionId: section.id, quote: section.body },
                { sectionId: "not-returned", quote: section.body },
                { sectionId: section.id, quote: "not in the section" },
              ],
              effortDays: null,
            },
          ],
        }),
      );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toEqual({
      kind: "search",
      searches: [{ callId: "search", query: "invoice address" }],
    });
    await expect(
      session.nextStep([{ callId: "search", sections: [section] }]),
    ).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "宛名を修正する",
          sectionIds: [section.id],
          quotes: { [section.id]: section.body },
          effortDays: null,
        },
      ],
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("submits directly without citation selection or contradiction checking", async () => {
    const fetch = vi.fn().mockResolvedValue(
      toolResponse("submit", "submit_draft", {
        items: [
          {
            category: "requirement",
            content: "宛名を修正する",
            citations: [],
            effortDays: null,
          },
        ],
      }),
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      async () => {
        throw new Error("citation selection must not run");
      },
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends Japanese verification, citation, and effort instructions as the system prompt and removes keywords", async () => {
    let body: Record<string, unknown> | undefined;
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        body = JSON.parse(await new Request(input, init).text()) as Record<
          string,
          unknown
        >;
        return toolResponse("submit", "submit_draft", { items: [] });
      },
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      noSectionSearch,
    );

    await session.nextStep([]);

    expect(body?.system).toEqual(expect.stringContaining("確かめる"));
    expect(body?.system).toEqual(
      expect.stringContaining(
        "引用は、項目が求める結果か、項目が変える今の動きを述べる文だけにする。",
      ),
    );
    expect(body?.system).toEqual(
      expect.stringContaining(
        "確認の観点は、操作と、確かめる値と、期待する結果を 1 つずつ書く。",
      ),
    );
    expect(body?.system).toEqual(expect.stringContaining("工数"));
    const tools = body?.tools as {
      name: string;
      input_schema: Record<string, unknown>;
    }[];
    const submit = tools.find((tool) => tool.name === "submit_draft");
    expect(submit?.input_schema).not.toEqual(
      expect.objectContaining({
        properties: expect.objectContaining({ keywords: expect.anything() }),
      }),
    );
  });

  it("retries once after invalid submit input and reports the error in a tool result", async () => {
    const requestBodies: Record<string, unknown>[] = [];
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        requestBodies.push(
          JSON.parse(await new Request(input, init).text()) as Record<
            string,
            unknown
          >,
        );
        return requestBodies.length === 1
          ? toolResponse("submit-1", "submit_draft", { items: "invalid" })
          : validSubmitResponse();
      },
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [expect.objectContaining({ content: "宛名を修正する" })],
    });
    expect(requestBodies).toHaveLength(2);
    const messages = requestBodies[1]?.messages as {
      role: string;
      content: unknown;
    }[];
    const errorResult = messages.at(-1)?.content as {
      type: string;
      is_error?: boolean;
      content?: string;
    }[];
    expect(errorResult).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "tool_result", is_error: true }),
      ]),
    );
    expect(JSON.stringify(errorResult)).toContain("invalid");
  });

  it("retries once after a text-only end turn and returns the submitted items", async () => {
    const requestBodies: Record<string, unknown>[] = [];
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        requestBodies.push(
          JSON.parse(await new Request(input, init).text()) as Record<
            string,
            unknown
          >,
        );
        return requestBodies.length === 1
          ? Response.json({ stop_reason: "end_turn", content: [] })
          : validSubmitResponse();
      },
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [expect.objectContaining({ content: "宛名を修正する" })],
    });
    expect(requestBodies).toHaveLength(2);
    const messages = requestBodies[1]?.messages as {
      role: string;
      content: unknown;
    }[];
    const errorResult = messages.at(-1)?.content as {
      type: string;
      is_error?: boolean;
      content?: string;
    }[];
    expect(errorResult).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "tool_result", is_error: true }),
      ]),
    );
    expect(JSON.stringify(errorResult)).toContain("model stopped");
  });

  it("rejects after invalid submit input twice", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        toolResponse("submit", "submit_draft", { items: "invalid" }),
      );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("nulls effortDays without an effort citation and removes effort only from estimate content", async () => {
    const fetch = vi.fn().mockResolvedValue(
      toolResponse("submit", "submit_draft", {
        items: [
          {
            category: "estimate",
            content: "実装（3人日）。確認。",
            citations: [],
            effortDays: 3,
          },
          {
            category: "estimate",
            content: "3人日。",
            citations: [],
            effortDays: 3,
          },
          {
            category: "requirement",
            content: "30日以内に削除する",
            citations: [],
            effortDays: 3,
          },
        ],
      }),
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "estimate",
          content: "実装。確認。",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
        {
          category: "requirement",
          content: "30日以内に削除する",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
      ],
    });
  });

  it("keeps invalid-session, model-stopped, and missing-tool guards", async () => {
    const stopped = new AnthropicDraftingModel(
      "fake-key",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ stop_reason: "end_turn", content: [] }),
        ),
    ).startSession(request, noSectionSearch);
    await expect(stopped.nextStep([])).rejects.toThrow("model stopped");

    const missingTool = new AnthropicDraftingModel(
      "fake-key",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ stop_reason: "tool_use", content: [] }),
        ),
    ).startSession(request, noSectionSearch);
    await expect(missingTool.nextStep([])).rejects.toThrow("missing tool");

    const invalidSession = new AnthropicDraftingModel(
      "fake-key",
      vi.fn(),
    ).startSession(request, noSectionSearch);
    await expect(
      invalidSession.nextStep([{ callId: "search", sections: [] }]),
    ).rejects.toThrow("invalid session");
  });
});
