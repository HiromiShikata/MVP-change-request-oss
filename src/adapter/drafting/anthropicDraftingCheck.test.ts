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

describe("Anthropic citation support check", () => {
  async function checkCitation(
    supported: { pair: number; quote: string }[] = [],
  ) {
    const calls: Request[] = [];
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        if (calls.length === 1)
          return Response.json({
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "search",
                name: "search_document_sections",
                input: { query: "authentication" },
              },
            ],
          });
        if (calls.length === 2)
          return Response.json({
            stop_reason: "tool_use",
            content: [
              {
                type: "tool_use",
                id: "submit",
                name: "submit_draft",
                input: {
                  items: [
                    {
                      category: "requirement",
                      content: "Keep the existing authentication method",
                      citations: [
                        {
                          sectionId: "s1",
                          quote:
                            "The existing authentication method must remain enabled.",
                        },
                      ],
                      effortDays: null,
                    },
                  ],
                },
              },
            ],
          });
        return Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({ contradicting: [], supported }),
            },
          ],
        });
      },
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession({
      model: "m",
      title: "Authentication",
      body: "Keep authentication",
      systemLabel: null,
    });
    await session.nextStep([]);
    const result = await session.nextStep([
      {
        callId: "search",
        sections: [
          {
            id: "s1",
            documentTitle: "spec",
            documentKind: "specification",
            location: "1",
            body: "The existing authentication method must remain enabled.",
          },
        ],
      },
    ]);
    const payload = JSON.parse(await calls[2].text()) as {
      messages: { content: string }[];
    };
    return { result, payload: JSON.parse(payload.messages[0].content) };
  }

  it("does not save a citation absent from supported pairs", async () => {
    const { result } = await checkCitation();
    expect(result).toMatchObject({
      kind: "submit",
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it.each([
    {
      quote: "The existing authentication method must remain enabled.",
      kept: true,
    },
    {
      quote: "The existing authentication method must be disabled.",
      kept: false,
    },
  ])(
    "validates the check quote against the section: $kept",
    async ({ quote, kept }) => {
      const { result } = await checkCitation([{ pair: 0, quote }]);
      expect(result).toMatchObject({
        kind: "submit",
        items: [
          { sectionIds: kept ? ["s1"] : [], quotes: kept ? { s1: quote } : {} },
        ],
      });
    },
  );

  it("sends the entry and cited section body to the check", async () => {
    const { payload } = await checkCitation();
    expect(payload).toMatchObject({
      entries: [
        { entry: 0, content: "Keep the existing authentication method" },
      ],
      sections: [
        {
          section: 0,
          text: "The existing authentication method must remain enabled.",
        },
      ],
      citations: [{ pair: 0, entry: 0, section: 0 }],
    });
  });
});
