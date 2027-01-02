import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";

import { AnthropicDraftingModel } from "./anthropicDraftingModel";

const noSectionSearch = async () => [];
const section = {
  id: "section-a",
  documentTitle: "Specification",
  documentKind: "specification" as const,
  location: "1",
  body: "The invoice address is displayed on the invoice.",
};

describe("AnthropicDraftingModel", () => {
  it("propagates citation selection API errors unchanged", async () => {
    const selectionError = new TypeError("Body has already been read");
    let callCount = 0;
    const fetch = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1)
        return Response.json({
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "search",
              name: "search_document_sections",
              input: { query: "query" },
            },
          ],
        });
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
                  content: "Requirement",
                  citations: [],
                  keywords: ["Requirement", "invoice"],
                  effortDays: null,
                },
              ],
            },
          },
        ],
      });
    });
    const model = new AnthropicDraftingModel("fake-key", fetch);
    const session = model.startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      async () => [section],
    );

    const client = (model as unknown as { client: Anthropic }).client;
    vi.spyOn(client.messages, "create").mockRejectedValue(selectionError);
    await session.nextStep([]);
    const actualError = await session
      .nextStep([
        {
          callId: "search",
          sections: [section],
        },
      ])
      .catch((error: unknown) => error);
    expect(actualError).toBe(selectionError);
  });

  it("sends strict tools and maps search and submit tool calls", async () => {
    const calls: Request[] = [];
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        const requestNumber = calls.length;
        if (requestNumber === 3) {
          return Response.json({
            stop_reason: "end_turn",
            content: [
              {
                type: "text",
                text: '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false,"unwrittenTargets":[]}],"supported":[{"pair":0,"claim":"要件","quote":"A sufficiently long cited sentence."}]}',
              },
            ],
          });
        }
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
                    citations: [
                      {
                        sectionId: "section-a",
                        quote: "A sufficiently long cited sentence.",
                      },
                    ],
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
    const session = model.startSession(
      {
        model: "claude-test",
        title: "依頼",
        body: "本文",
        systemLabel: null,
      },
      noSectionSearch,
    );
    const search = await session.nextStep([]);
    expect(search).toEqual({
      kind: "search",
      searches: [{ callId: "search-call", query: "二文字" }],
    });
    const submit = await session.nextStep([
      {
        callId: "search-call",
        sections: [
          {
            id: "section-a",
            documentTitle: "spec",
            documentKind: "specification",
            location: "1",
            body: "A sufficiently long cited sentence.",
          },
        ],
      },
    ]);
    expect(submit).toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "要件",
          sectionIds: ["section-a"],
          quotes: { "section-a": "A sufficiently long cited sentence." },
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

  it("describes a required verbatim quote for each submitted citation", async () => {
    let body: Record<string, unknown> = {};
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        body = JSON.parse(await new Request(input, init).text());
        return Response.json({
          stop_reason: "tool_use",
          content: [
            {
              type: "tool_use",
              id: "submit",
              name: "submit_draft",
              input: { items: [] },
            },
          ],
        });
      },
    );
    const session = new AnthropicDraftingModel("fake-key", fetch).startSession(
      {
        model: "m",
        title: "t",
        body: "b",
        systemLabel: null,
      },
      noSectionSearch,
    );
    await session.nextStep([]);
    expect(body.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "submit_draft",
          input_schema: {
            type: "object",
            properties: {
              items: {
                type: "array",
                items: expect.objectContaining({
                  properties: expect.objectContaining({
                    citations: {
                      type: "array",
                      items: expect.objectContaining({
                        properties: expect.objectContaining({
                          sectionId: { type: "string" },
                          quote: expect.objectContaining({ type: "string" }),
                        }),
                        required: expect.arrayContaining([
                          "sectionId",
                          "quote",
                        ]),
                      }),
                    },
                  }),
                }),
              },
            },
            required: ["items"],
            additionalProperties: false,
          },
        }),
      ]),
    );
  });

  it.each([
    {
      name: "verbatim from the end of the full section",
      body: `${"prefix ".repeat(500)}A complete supported sentence appears here.`,
      quote: "A complete supported sentence appears here.",
      kept: true,
    },
    {
      name: "whitespace differences",
      body: "A complete supported\nsentence appears here.",
      quote: "A complete supported sentence appears here.",
      kept: true,
    },
    {
      name: "not in the section",
      body: "A complete supported sentence appears here.",
      quote: "A complete unsupported sentence appears here.",
      kept: false,
    },
    {
      name: "heading only",
      body: "## A sufficiently long heading",
      quote: "## A sufficiently long heading",
      kept: false,
    },
    {
      name: "word inside a sentence",
      body: "A complete sentence contains Short text.",
      quote: "Short text",
      kept: false,
    },
    {
      name: "unknown section",
      body: "A complete supported sentence appears here.",
      quote: "A complete supported sentence appears here.",
      kept: false,
      citationId: "unknown",
    },
  ])(
    "validates $name citation",
    async ({ body, quote, kept, citationId = "s1" }) => {
      let callCount = 0;
      const fetch = vi.fn(async () => {
        callCount++;
        if (callCount === 3) {
          return Response.json({
            stop_reason: "end_turn",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  requestedOutcome: "Keep the requested behavior.",
                  verdicts: [
                    {
                      entry: 0,
                      conflictingClause: "",
                      contradicting: false,
                      unwrittenTargets: [],
                    },
                  ],
                  supported: [{ pair: 0, claim: "Requirement", quote }],
                }),
              },
            ],
          });
        }
        return Response.json({
          stop_reason: "tool_use",
          content: [
            callCount === 1
              ? {
                  type: "tool_use",
                  id: "search",
                  name: "search_document_sections",
                  input: { query: "query" },
                }
              : {
                  type: "tool_use",
                  id: "submit",
                  name: "submit_draft",
                  input: {
                    items: [
                      {
                        category: "requirement",
                        content: "Requirement",
                        citations: [{ sectionId: citationId, quote }],
                        effortDays: null,
                      },
                    ],
                  },
                },
          ],
        });
      });
      const session = new AnthropicDraftingModel(
        "fake-key",
        fetch,
      ).startSession(
        { model: "m", title: "t", body: "b", systemLabel: null },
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
              body,
            },
          ],
        },
      ]);
      expect(result).toEqual({
        kind: "submit",
        items: [
          {
            category: "requirement",
            content: "Requirement",
            sectionIds: kept ? ["s1"] : [],
            quotes: kept ? { s1: quote } : {},
            effortDays: null,
          },
        ],
      });
    },
  );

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
    const session = model.startSession(
      {
        model: "claude-test",
        title: "title",
        body: "body",
        systemLabel: "system",
      },
      noSectionSearch,
    );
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
    ).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      noSectionSearch,
    );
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
    ).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      noSectionSearch,
    );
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
    ).startSession(
      { model: "m", title: "t", body: "b", systemLabel: null },
      noSectionSearch,
    );
    await expect(invalidSearchSession.nextStep([])).rejects.toThrow();
  });

  it("retries one malformed check reply and accepts the second reply", async () => {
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
                    content: "Keep the address",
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
          content: [{ type: "text", text: "malformed" }],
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
                  {
                    entry: 0,
                    conflictingClause: "",
                    contradicting: false,
                    unwrittenTargets: [],
                  },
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
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("does not keep a citation whose claim is absent from the entry", async () => {
    const sectionBody = "The address is shown on the invoice.";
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
                    content: "Show the address",
                    citations: [{ sectionId: "s1", quote: sectionBody }],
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
                  {
                    entry: 0,
                    conflictingClause: "",
                    contradicting: false,
                    unwrittenTargets: [],
                  },
                ],
                supported: [
                  { pair: 0, claim: "unrelated feature", quote: sectionBody },
                ],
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
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("drops an affected scope item naming an unwritten target", async () => {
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
                    category: "affected_scope",
                    content: "Admin screen",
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
                  {
                    entry: 0,
                    conflictingClause: "",
                    contradicting: false,
                    unwrittenTargets: ["Admin screen"],
                  },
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

    await expect(session.nextStep([])).resolves.toMatchObject({ items: [] });
  });
});
