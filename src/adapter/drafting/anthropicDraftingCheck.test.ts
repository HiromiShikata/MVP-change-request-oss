import { describe, expect, it, vi } from "vitest";

import { AnthropicDraftingModel } from "./anthropicDraftingModel";

const noSectionSearch = async () => [];

const draftItems = [
  {
    category: "requirement",
    content: "Keep the existing authentication method",
    citations: [],
    effortDays: null,
  },
  {
    category: "requirement",
    content:
      "Keep the existing authentication method and remove its audit trail",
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
    )
    .mockResolvedValueOnce(
      Response.json({
        stop_reason: "end_turn",
        content: [{ type: "text", text: reply }],
      }),
    );
  return new AnthropicDraftingModel("fake-key", fetch).startSession(
    {
      model: "claude-test",
      title: "Authentication",
      body: "Keep the existing authentication method.",
      systemLabel: null,
    },
    noSectionSearch,
  );
}

describe("Anthropic draft contradiction check", () => {
  it("drops contradicting items and keeps the remaining items", async () => {
    const session = sessionWithCheckReply(
      JSON.stringify({
        requestedOutcome: "Keep the existing authentication method.",
        verdicts: [
          { entry: 0, conflictingClause: "", contradicting: false },
          {
            entry: 1,
            conflictingClause: "remove its audit trail",
            contradicting: true,
            unwrittenTargets: [],
          },
        ],
        supported: [],
      }),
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
      JSON.stringify({
        requestedOutcome: "Keep the existing authentication method.",
        verdicts: [0, 1].map((entry) => ({
          entry,
          conflictingClause: "Remove the existing authentication method",
          contradicting: true,
          unwrittenTargets: [],
        })),
        supported: [],
      }),
    );
    await expect(session.nextStep([])).rejects.toThrow(
      "no item consistent with the request",
    );
  });
});

describe("Anthropic citation support check", () => {
  it("searches submitted items and selects a citation before checking them", async () => {
    const calls: Request[] = [];
    const section = {
      id: "found-section",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The requested address must appear on the invoice.",
    };
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        if (calls.length === 1)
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
                      content: "Show the address on the invoice",
                      citations: [],
                      keywords: [],
                      effortDays: null,
                    },
                  ],
                },
              },
            ],
          });
        if (calls.length === 2)
          return Response.json({
            stop_reason: "end_turn",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  selections: [{ entry: 0, sectionId: section.id }],
                }),
              },
            ],
          });
        return Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                requestedOutcome: "Keep the requested behavior.",
                verdicts: [
                  { entry: 0, conflictingClause: "", contradicting: false },
                ],
                supported: [
                  {
                    pair: 0,
                    claim: "Show the address on the invoice",
                    quote: section.body,
                  },
                ],
              }),
            },
          ],
        });
      },
    );
    const queries: string[] = [];
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      {
        model: "m",
        title: "Authentication",
        body: "Show the address",
        systemLabel: null,
      },
      async (query) => {
        queries.push(query);
        return [section];
      },
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      items: [
        { sectionIds: [section.id], quotes: { [section.id]: section.body } },
      ],
    });
    expect(queries).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });

  it("leaves an item uncited when citation selection explicitly returns none", async () => {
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
              input: {
                items: [
                  {
                    category: "requirement",
                    content: "Change the address",
                    citations: [],
                    keywords: [],
                    effortDays: null,
                  },
                ],
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                selections: [{ entry: 0, sectionId: "none" }],
              }),
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                requestedOutcome: "Keep the requested behavior.",
                verdicts: [
                  { entry: 0, conflictingClause: "", contradicting: false },
                ],
                supported: [],
              }),
            },
          ],
        }),
      );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      async () => [
        {
          id: "candidate",
          documentTitle: "Specification",
          documentKind: "specification",
          location: "1",
          body: "The address is optional.",
        },
      ],
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("retries unanswered selection once and errors", async () => {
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
              input: {
                items: [
                  {
                    category: "requirement",
                    content: "Change the address",
                    citations: [],
                    effortDays: null,
                  },
                ],
              },
            },
          ],
        }),
      )
      .mockImplementation(() =>
        Promise.resolve(
          Response.json({
            stop_reason: "end_turn",
            content: [
              { type: "text", text: JSON.stringify({ selections: [] }) },
            ],
          }),
        ),
      );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      async () => [
        {
          id: "candidate",
          documentTitle: "Specification",
          documentKind: "specification",
          location: "1",
          body: "The address is optional.",
        },
      ],
    );

    await expect(session.nextStep([])).rejects.toThrow(
      "incomplete citation selection",
    );
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("treats a section outside candidates as unanswered", async () => {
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
              input: {
                items: [
                  {
                    category: "requirement",
                    content: "Change the address",
                    citations: [],
                    effortDays: null,
                  },
                ],
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                selections: [{ entry: 0, sectionId: "outside" }],
              }),
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                selections: [{ entry: 0, sectionId: "none" }],
              }),
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                requestedOutcome: "Keep the requested behavior.",
                verdicts: [
                  { entry: 0, conflictingClause: "", contradicting: false },
                ],
                supported: [],
              }),
            },
          ],
        }),
      );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      async () => [
        {
          id: "candidate",
          documentTitle: "Specification",
          documentKind: "specification",
          location: "1",
          body: "The address is optional.",
        },
      ],
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("does not make a selection call when searches return no candidates", async () => {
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
              input: {
                items: [
                  {
                    category: "requirement",
                    content: "Change the address",
                    citations: [],
                    effortDays: null,
                  },
                ],
              },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          stop_reason: "end_turn",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                requestedOutcome: "Keep the requested behavior.",
                verdicts: [
                  { entry: 0, conflictingClause: "", contradicting: false },
                ],
                supported: [],
              }),
            },
          ],
        }),
      );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  async function checkCitation(
    supported: { pair: number; claim: string; quote: string }[] = [],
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
              text: JSON.stringify({
                requestedOutcome: "Keep the requested behavior.",
                verdicts: [
                  { entry: 0, conflictingClause: "", contradicting: false },
                ],
                supported,
              }),
            },
          ],
        });
      },
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      {
        model: "m",
        title: "Authentication",
        body: "Keep authentication",
        systemLabel: null,
      },
      noSectionSearch,
    );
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
      const { result } = await checkCitation([
        { pair: 0, claim: "existing authentication method", quote },
      ]);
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
