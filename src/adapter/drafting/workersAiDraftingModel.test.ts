import { describe, expect, it } from "vitest";
import type { DraftingStep } from "../../domain/usecase/adapter-interface/draftingModel";
import { WorkersAiDraftingModel } from "./workersAiDraftingModel";

const request = {
  model: "unused-by-workers-ai",
  title: "請求書の宛名を変更",
  body: "宛名を修正してください",
  systemLabel: "請求",
};

function scriptedAi(replies: unknown[]) {
  const calls: { model: string; input: unknown }[] = [];
  return {
    calls,
    ai: {
      run: async (model: string, input: unknown) => {
        calls.push({ model, input: JSON.parse(JSON.stringify(input)) });
        const reply = replies.shift();
        if (reply === undefined) throw new Error("no scripted reply");
        return { response: reply };
      },
    },
  };
}

function scriptedAiResults(results: unknown[]) {
  const calls: { model: string; input: unknown }[] = [];
  return {
    calls,
    ai: {
      run: async (model: string, input: unknown) => {
        calls.push({ model, input: JSON.parse(JSON.stringify(input)) });
        const result = results.shift();
        if (result === undefined) throw new Error("no scripted result");
        return result;
      },
    },
  };
}

describe("WorkersAiDraftingModel", () => {
  it("requests the drafting action schema on every normal call", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await session.nextStep([]);

    const responseFormat = (calls[0].input as { response_format: unknown })
      .response_format as {
      type: string;
      json_schema: {
        type: string;
        required: string[];
        properties: {
          action: { enum: string[] };
          queries: { type: string; items: { type: string }; maxItems: number };
          requirement: {
            type: string;
            items: { type: string; properties: Record<string, unknown> };
          };
          affected_scope: {
            type: string;
            items: { type: string; properties: Record<string, unknown> };
          };
          test_viewpoint: {
            type: string;
            items: { type: string; properties: Record<string, unknown> };
          };
          estimate: {
            type: string;
            items: { type: string; properties: Record<string, unknown> };
          };
        };
      };
    };
    expect(responseFormat.type).toBe("json_schema");
    expect(responseFormat.json_schema.type).toBe("object");
    expect(responseFormat.json_schema.required).toContain("action");
    expect(responseFormat.json_schema.properties.action.enum).toEqual([
      "search",
      "submit",
    ]);
    expect(responseFormat.json_schema.properties.queries).toEqual({
      type: "array",
      items: { type: "string" },
      maxItems: 8,
    });
    for (const category of [
      "requirement",
      "affected_scope",
      "test_viewpoint",
      "estimate",
    ]) {
      const categorySchema = responseFormat.json_schema.properties[category];
      expect(categorySchema.type).toBe("array");
      expect(categorySchema.items.type).toBe("object");
      expect(categorySchema.items.properties).toEqual({
        content: { type: "string" },
        sectionIds: { type: "array", items: { type: "string" }, maxItems: 2 },
        effortDays: { type: ["number", "null"] },
      });
    }
    expect(
      (responseFormat.json_schema.properties as Record<string, unknown>).items,
    ).toBeUndefined();
  });

  it("keeps the matching section in the model input when the request is long", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession({
      ...request,
      body: "宛名の変更の要件 ".repeat(1000),
    });
    await session.nextStep([]);
    await session.nextStep([
      {
        callId: "search-1-0",
        sections: [
          {
            id: "section-address",
            documentTitle: "仕様書",
            documentKind: "specification",
            location: "section-address",
            body: "宛名の変更は請求書に反映する",
          },
        ],
      },
    ]);
    const submitInput = JSON.stringify(calls[1].input);
    expect(submitInput).toContain("section-address");
    expect(submitInput).toContain("宛名の変更は請求書に反映する");
  });

  it("keeps a found section in a bounded drafting input for a maximum-length request", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
    ]);
    const prefix = `依頼タイトル: ${request.title}\n本文: `;
    const suffix = `\nシステム: ${request.systemLabel}`;
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession({
      ...request,
      body: "x".repeat(11500 - prefix.length - suffix.length),
    });

    await session.nextStep([]);
    await session.nextStep([
      {
        callId: "search-1-0",
        sections: [
          {
            id: "found-section",
            documentTitle: "仕様書",
            documentKind: "specification",
            location: "found-section",
            body: "最大長の依頼でも残る検索結果",
          },
        ],
      },
    ]);

    const draftingCall = calls[1];
    if (!draftingCall) throw new Error("missing drafting call");
    const messages = (
      draftingCall.input as {
        messages: { content: string }[];
      }
    ).messages;
    expect(messages.map((message) => message.content).join(" ")).toContain(
      "最大長の依頼でも残る検索結果",
    );
    expect(
      messages.reduce((total, message) => total + message.content.length, 0),
    ).toBeLessThanOrEqual(21000);
  });

  it("accepts a request whose composed first user message is exactly 11500 characters", async () => {
    const prefix = `依頼タイトル: ${request.title}\n本文: `;
    const suffix = `\nシステム: ${request.systemLabel}`;
    const body = "x".repeat(11500 - prefix.length - suffix.length);
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
    ]);

    const session = new WorkersAiDraftingModel(ai, "model-a").startSession({
      ...request,
      body,
    });
    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "search",
    });
    const draftingCall = calls[0];
    if (!draftingCall) throw new Error("missing drafting call");
    expect(
      (draftingCall.input as { messages: { role: string; content: string }[] })
        .messages[1],
    ).toEqual({ role: "user", content: `${prefix}${body}${suffix}` });
  });

  it("rejects a request whose composed first user message exceeds 11500 characters", async () => {
    const prefix = `依頼タイトル: ${request.title}\n本文: `;
    const suffix = `\nシステム: ${request.systemLabel}`;
    const body = "x".repeat(11501 - prefix.length - suffix.length);
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
    ]);

    const session = new WorkersAiDraftingModel(ai, "model-a").startSession({
      ...request,
      body,
    });
    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI request is too long to draft",
    );
    expect(calls).toHaveLength(0);
  });

  it("rejects replies cut off at the output limit in every reply shape", async () => {
    const cases = [
      {
        name: "choices finish reason",
        result: {
          response:
            '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
          choices: [{ finish_reason: "length" }],
        },
      },
      {
        name: "top-level finish reason",
        result: {
          response:
            '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
          finish_reason: "length",
        },
      },
      {
        name: "completion token count",
        result: {
          response:
            '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
          usage: { completion_tokens: 4000 },
        },
      },
    ];

    for (const item of cases) {
      const { ai } = scriptedAiResults([item.result]);
      const session = new WorkersAiDraftingModel(
        ai,
        "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      ).startSession(request);
      await expect(session.nextStep([])).rejects.toThrow();
    }
  });

  it("rejects incomplete JSON with a drafting reply error", async () => {
    const { ai } = scriptedAiResults([
      {
        response:
          '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]',
        choices: [{ finish_reason: "length" }],
        usage: { completion_tokens: 4000 },
      },
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    ).startSession(request);

    await expect(session.nextStep([])).rejects.toThrow(
      "invalid drafting reply",
    );
  });

  it("rejects a default-model reply stopped for length", async () => {
    const { ai } = scriptedAiResults([
      {
        choices: [
          {
            message: {
              role: "assistant",
              content:
                '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]',
            },
            finish_reason: "length",
          },
        ],
      },
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);

    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI stopped for length",
    );
  });

  it("accepts replies below the output limit when they stop or have no finish reason", async () => {
    const cases = [
      {
        name: "stop finish reason",
        result: {
          response:
            '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
          choices: [{ finish_reason: "stop" }],
          usage: { completion_tokens: 3999 },
        },
      },
      {
        name: "no finish reason",
        result: {
          response:
            '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
          usage: { completion_tokens: 3999 },
        },
      },
    ];

    for (const item of cases) {
      const { ai } = scriptedAiResults([item.result]);
      const session = new WorkersAiDraftingModel(ai).startSession(request);
      await expect(session.nextStep([])).resolves.toEqual({
        kind: "submit",
        items: [],
      });
    }
  });

  it("allows several entries per category and instructs the model to itemize distinct criteria", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"submit","requirement":[{"content":"要件","sectionIds":[],"effortDays":null}],"affected_scope":[{"content":"範囲","sectionIds":[],"effortDays":1}],"test_viewpoint":[{"content":"確認","sectionIds":[],"effortDays":null}],"estimate":[{"content":"見積","sectionIds":[],"effortDays":2}]}',
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    const step = await session.nextStep([]);
    const responseFormat = (calls[0].input as { response_format: unknown })
      .response_format as {
      json_schema: {
        properties: {
          requirement: { items: { maxItems?: number } };
        };
      };
    };
    const systemPrompt = (
      calls[0].input as { messages: { role: string; content: string }[] }
    ).messages[0]?.content;

    expect(step).toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "要件",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
        {
          category: "affected_scope",
          content: "範囲",
          sectionIds: [],
          quotes: {},
          effortDays: 1,
        },
        {
          category: "test_viewpoint",
          content: "確認",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
        {
          category: "estimate",
          content: "見積",
          sectionIds: [],
          quotes: {},
          effortDays: 2,
        },
      ],
    });
    expect(
      responseFormat.json_schema.properties.requirement.items.maxItems,
    ).not.toBe(1);
    expect(systemPrompt).toContain("one requirement entry for every goal");
    expect(systemPrompt).toContain("affected_scope");
    expect(systemPrompt).toContain("test viewpoint");
    expect(systemPrompt).toContain("estimate");
  });

  it("instructs the model to itemize each applicable category", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await session.nextStep([]);

    const systemPrompt = (
      calls[0].input as { messages: { role: string; content: string }[] }
    ).messages[0]?.content;

    expect(systemPrompt).toContain(
      "one requirement entry for every goal, completion condition and scope limit stated in the request, never merging two",
    );
  });

  it("keeps multi-turn search context within the character budget without duplicating sections per call", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["一"]}',
      '{"action":"search","queries":["二"]}',
      '{"action":"search","queries":["三"]}',
      '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    const section = (id: string, marker: string) => ({
      id,
      documentTitle: "仕様書",
      documentKind: "specification",
      location: id,
      body: `${marker}${"長い本文".repeat(1500)}${marker}-末尾`,
    });
    const firstResults = [
      {
        callId: "search-1-0",
        sections: [section("section-first", "first")],
      },
      {
        callId: "search-1-1",
        sections: Array.from({ length: 8 }, (_, index) =>
          section(`section-${index}`, `body-${index}`),
        ),
      },
    ];
    const secondResults = [
      {
        callId: "search-2-0",
        sections: [
          section("section-first", "first"),
          section("section-new", "new"),
        ],
      },
    ];
    const thirdResults = [
      {
        callId: "search-3-0",
        sections: [
          section("section-new", "new"),
          section("section-third", "third"),
        ],
      },
    ];

    await session.nextStep([]);
    await session.nextStep(firstResults);
    await session.nextStep(secondResults);
    await session.nextStep(thirdResults);

    for (const call of calls) {
      expect(
        (call.input as { response_format: { type: string } }).response_format
          .type,
      ).toBe("json_schema");
      const messages = (
        call.input as {
          messages: { role: string; content: string }[];
        }
      ).messages;
      expect(
        messages.reduce((total, message) => total + message.content.length, 0),
      ).toBeLessThanOrEqual(16000);
    }
    const secondCallMessages = (
      calls[1].input as {
        messages: { content: string }[];
      }
    ).messages;
    const thirdCallMessages = (
      calls[2].input as {
        messages: { content: string }[];
      }
    ).messages;
    const fourthCallMessages = (
      calls[3].input as {
        messages: { content: string }[];
      }
    ).messages;
    const callSections = [
      { messages: secondCallMessages, ids: ["section-first"] },
      {
        messages: thirdCallMessages,
        ids: ["section-first", "section-new"],
      },
      {
        messages: fourthCallMessages,
        ids: ["section-first", "section-new", "section-third"],
      },
    ];
    for (const { messages, ids } of callSections) {
      const sectionIds = messages.flatMap((message) => {
        if (!message.content.startsWith("検索結果: ")) return [];
        const sections = JSON.parse(
          message.content.slice("検索結果: ".length),
        ) as { section: { id: string } }[];
        return sections.map((entry) => entry.section.id);
      });
      for (const id of ids) {
        expect(sectionIds.filter((sectionId) => sectionId === id)).toHaveLength(
          1,
        );
      }
    }
    const secondCallResults = secondCallMessages.at(-1)?.content ?? "";
    expect(secondCallResults).toContain("first");
    expect(secondCallResults).not.toContain("first-末尾");
  });

  it("requires submit after the third search turn", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["一"]}',
      '{"action":"search","queries":["二"]}',
      '{"action":"search","queries":["三"]}',
      '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    const results = (turn: number) => [
      {
        callId: `search-${turn}-0`,
        sections: [
          {
            id: `section-${turn}`,
            documentTitle: "仕様書",
            documentKind: "specification",
            location: String(turn),
            body: `本文${turn}`,
          },
        ],
      },
    ];

    await session.nextStep([]);
    await session.nextStep(results(1));
    await session.nextStep(results(2));
    await session.nextStep(results(3));

    const responseFormat = (calls[3].input as { response_format: unknown })
      .response_format as {
      type: string;
      json_schema: {
        required: string[];
        properties: { action: { enum: string[] } };
      };
    };
    expect(responseFormat.type).toBe("json_schema");
    expect(responseFormat.json_schema.properties.action.enum).toEqual([
      "submit",
    ]);
    expect(responseFormat.json_schema.required).toEqual([
      "action",
      "requirement",
      "affected_scope",
      "test_viewpoint",
      "estimate",
    ]);
  });

  it("allows another search after a turn with no matching sections", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["存在しない語"]}',
      '{"action":"search","queries":["別の語"]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await session.nextStep([]);
    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [],
        },
      ]),
    ).resolves.toMatchObject({ kind: "search" });

    const secondCall = calls[1].input as {
      messages: { role: string; content: string }[];
      response_format: {
        json_schema: { properties: { action: { enum: string[] } } };
      };
    };
    expect(
      secondCall.response_format.json_schema.properties.action.enum,
    ).toEqual(["search", "submit"]);
    expect(
      secondCall.messages.some((message) =>
        message.content.includes("検索結果"),
      ),
    ).toBe(true);
  });

  it("turns the model reply into search or submit steps", async () => {
    const cases: {
      name: string;
      reply: string;
      expected: DraftingStep;
      checkReply?: string;
    }[] = [
      {
        name: "search queries become callIds",
        reply: '{"action":"search","queries":["宛名","請求書"]}',
        expected: {
          kind: "search",
          searches: [
            { callId: "search-1-0", query: "宛名" },
            { callId: "search-1-1", query: "請求書" },
          ],
        },
      },
      {
        name: "a JSON object wrapped in prose is accepted",
        reply:
          'はい。{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
        expected: { kind: "submit", items: [] },
        checkReply: undefined,
      },
      {
        name: "submit keeps a validated proposal",
        reply:
          '{"action":"submit","requirement":[],"affected_scope":[{"content":"宛名の欄","sectionIds":["s1"],"effortDays":0.5}],"test_viewpoint":[],"estimate":[]}',
        expected: {
          kind: "submit",
          items: [
            {
              category: "affected_scope",
              content: "宛名の欄",
              sectionIds: [],
              quotes: {},
              effortDays: 0.5,
            },
          ],
        },
        checkReply: '{"contradicting":[],"supported":[]}',
      },
    ];
    for (const item of cases) {
      const { ai } = scriptedAi(
        item.checkReply === undefined
          ? [item.reply]
          : [item.reply, item.checkReply],
      );
      const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
        request,
      );
      expect({ name: item.name, step: await session.nextStep([]) }).toEqual({
        name: item.name,
        step: item.expected,
      });
    }
  });

  it("normalizes string and object responses into the same steps and JSON history", async () => {
    const cases: {
      name: string;
      response: string | Record<string, unknown>;
      expected: DraftingStep;
    }[] = [
      {
        name: "search string response",
        response: '{"action":"search","queries":["宛名"]}',
        expected: {
          kind: "search",
          searches: [{ callId: "search-1-0", query: "宛名" }],
        },
      },
      {
        name: "search object response",
        response: { action: "search", queries: ["宛名"] },
        expected: {
          kind: "search",
          searches: [{ callId: "search-1-0", query: "宛名" }],
        },
      },
      {
        name: "submit string response",
        response:
          '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
        expected: { kind: "submit", items: [] },
      },
      {
        name: "submit object response",
        response: {
          action: "submit",
          requirement: [],
          affected_scope: [],
          test_viewpoint: [],
          estimate: [],
        },
        expected: { kind: "submit", items: [] },
      },
    ];
    for (const item of cases) {
      const { ai, calls } = scriptedAi([item.response, item.response]);
      const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
        request,
      );
      expect(await session.nextStep([])).toEqual(item.expected);
      if (item.expected.kind === "search") {
        await session.nextStep([
          {
            callId: "search-1-0",
            sections: [
              {
                id: "s1",
                documentTitle: "仕様書",
                documentKind: "specification",
                location: "1",
                body: "宛名",
              },
            ],
          },
        ]);
        const second = calls[1]?.input as {
          messages: { role: string; content: string }[];
        };
        expect(second.messages.at(-2)).toEqual({
          role: "assistant",
          content:
            typeof item.response === "string"
              ? item.response
              : JSON.stringify(item.response),
        });
      }
    }
  });

  it("rejects replies that are not a valid drafting step", async () => {
    const cases = [
      "no json at all",
      '{"action":"delete"}',
      '{"action":"search","queries":"not a list"}',
    ];
    for (const reply of cases) {
      const { ai } = scriptedAi([reply]);
      const session = new WorkersAiDraftingModel(ai).startSession(request);
      await expect(session.nextStep([])).rejects.toThrow();
    }
  });

  it("rejects a submit category that is not an array with the contract error", async () => {
    const { ai } = scriptedAi([
      '{"action":"submit","requirement":[],"affected_scope":"not an array","test_viewpoint":[],"estimate":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);
    await expect(session.nextStep([])).rejects.toThrow("invalid submit");
  });

  it("omits items for submit categories that are missing", async () => {
    const { ai } = scriptedAi([
      '{"action":"submit","requirement":[{"content":"要件","sectionIds":[],"effortDays":null}]}',
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);
    await expect(session.nextStep([])).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "要件",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
      ],
    });
  });

  it("calls the configured model with the conversation and returns search results to it", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","requirement":[],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    await session.nextStep([]);
    await session.nextStep([
      {
        callId: "search-1-0",
        sections: [
          {
            id: "s1",
            documentTitle: "仕様書",
            documentKind: "specification",
            location: "1",
            body: "宛名",
          },
        ],
      },
    ]);
    const second = calls[1].input as {
      messages: { role: string; content: string }[];
    };
    expect(calls.map((call) => call.model)).toEqual(["model-a", "model-a"]);
    expect(second.messages.at(-1)?.content).toContain("search-1-0");
    expect(second.messages.at(-1)?.content).toContain("s1");
  });

  it("retries a recorded submit whose requirement entries have no Japanese characters", async () => {
    const recordedBadReply =
      '{"action":"submit","requirement":[{"content":"console UI ","sectionIds":[],"effortDays":null},{"content":"E2E ","sectionIds":[],"effortDays":null},{"content":"non-deterministic failure","sectionIds":[],"effortDays":null},{"content":"consoleOfflineStatusSubmit","sectionIds":["c1b5ecd9-7bd1-4c94-a5a0-c27da399a04c"],"effortDays":null},{"content":"console UI E2E consoleOfflineStatusSubmit fails non-deterministically","sectionIds":["7a0552cb-6d55-4f42-8418-e9354296165c"],"effortDays":null}],"affected_scope":[{"content":"console UI","sectionIds":["c1b5ecd9-7bd1-4c94-a5a0-c27da399a04c"],"effortDays":null},{"content":"E2E test","sectionIds":[],"effortDays":null},{"content":"consoleOfflineStatusSubmit.spec.ts","sectionIds":["c1b5ecd9-7bd1-4c94-a5a0-c27da399a04c"],"effortDays":null}],"test_viewpoint":[{"content":"console UI E2E test","sectionIds":[],"effortDays":null},{"content":"non-deterministic failure","sectionIds":[],"effortDays":null}],"estimate":[{"content":"investigate and fix the non-deterministic failure","sectionIds":[],"effortDays":3}]}';
    const validReply =
      '{"action":"submit","requirement":[{"content":"画面の不安定な失敗を修正する","sectionIds":[],"effortDays":null}],"affected_scope":[{"content":"README.md","sectionIds":[],"effortDays":null}],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      recordedBadReply,
      validReply,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await expect(session.nextStep([])).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "画面の不安定な失敗を修正する",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
        {
          category: "affected_scope",
          content: "README.md",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
      ],
    });
    expect(calls).toHaveLength(3);
    expect(calls[1]?.input).toEqual(calls[0]?.input);
  });

  it("retries when one requirement entry has no Japanese characters", async () => {
    const firstReply =
      '{"action":"submit","requirement":[{"content":"要件は日本語","sectionIds":[],"effortDays":null},{"content":"search-keyword","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const secondReply =
      '{"action":"submit","requirement":[{"content":"要件は日本語","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      firstReply,
      secondReply,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "要件は日本語",
        },
      ],
    });
    expect(calls).toHaveLength(3);
    expect(calls[1]?.input).toEqual(calls[0]?.input);
  });

  it("rejects a second submit whose requirement entry has no Japanese characters", async () => {
    const nonJapaneseReply =
      '{"action":"submit","requirement":[{"content":"search-keyword","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([nonJapaneseReply, nonJapaneseReply]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI submitted non-Japanese requirements",
    );
    expect(calls).toHaveLength(2);
    expect(calls[1]?.input).toEqual(calls[0]?.input);
  });

  it("accepts Japanese requirements when another category has no Japanese characters", async () => {
    const reply =
      '{"action":"submit","requirement":[{"content":"要件は日本語","sectionIds":[],"effortDays":null}],"affected_scope":[{"content":"README.md","sectionIds":[],"effortDays":null}],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      reply,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "要件は日本語",
        },
        {
          category: "affected_scope",
          content: "README.md",
        },
      ],
    });
    expect(calls).toHaveLength(2);
  });

  it.each([
    {
      name: "string response",
      response: JSON.stringify({
        contradicting: [],
        supported: [
          { pair: 0, quote: "A".repeat(15) },
          { pair: 2, quote: "B".repeat(15) },
        ],
      }),
    },
    {
      name: "object response",
      response: {
        contradicting: [],
        supported: [
          { pair: 0, quote: "A".repeat(15) },
          { pair: 2, quote: "B".repeat(15) },
        ],
      },
    },
  ])(
    "checks returned citations once after an accepted submit with a $name",
    async ({ response }) => {
      const submit =
        '{"action":"submit","requirement":[{"content":"要件A","sectionIds":["s1","s1b","missing"],"effortDays":null},{"content":"要件B","sectionIds":["s2"],"effortDays":1}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
      const { ai, calls } = scriptedAi([submit, response]);
      const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
        request,
      );

      await expect(
        session.nextStep([
          {
            callId: "search-1-0",
            sections: [
              {
                id: "s1",
                documentTitle: "仕様書",
                documentKind: "specification",
                location: "1",
                body: "A".repeat(900),
              },
              {
                id: "s2",
                documentTitle: "仕様書",
                documentKind: "specification",
                location: "2",
                body: "B".repeat(900),
              },
              {
                id: "s1b",
                documentTitle: "仕様書",
                documentKind: "specification",
                location: "1b",
                body: "C".repeat(900),
              },
            ],
          },
        ]),
      ).resolves.toEqual({
        kind: "submit",
        items: [
          {
            category: "requirement",
            content: "要件A",
            sectionIds: ["s1"],
            quotes: { s1: "A".repeat(15) },
            effortDays: null,
          },
          {
            category: "requirement",
            content: "要件B",
            sectionIds: ["s2"],
            quotes: { s2: "B".repeat(15) },
            effortDays: 1,
          },
        ],
      });
      expect(calls).toHaveLength(2);
      const checkInput = calls[1]?.input as {
        messages: { role: string; content: string }[];
        response_format: unknown;
      };
      expect(checkInput.messages).toEqual([
        {
          role: "system",
          content: expect.any(String),
        },
        {
          role: "user",
          content: JSON.stringify({
            request:
              "依頼タイトル: 請求書の宛名を変更\n本文: 宛名を修正してください\nシステム: 請求",
            entries: [
              { entry: 0, content: "要件A" },
              { entry: 1, content: "要件B" },
            ],
            sections: [
              { section: 0, text: "A".repeat(900) },
              { section: 1, text: "C".repeat(900) },
              { section: 2, text: "B".repeat(900) },
            ],
            citations: [
              { pair: 0, entry: 0, section: 0 },
              { pair: 1, entry: 0, section: 1 },
              { pair: 2, entry: 1, section: 2 },
            ],
          }),
        },
      ]);
      expect(checkInput.response_format).toEqual({
        type: "json_schema",
        json_schema: {
          type: "object",
          required: ["contradicting", "supported"],
          properties: {
            contradicting: { type: "array", items: { type: "integer" } },
            supported: {
              type: "array",
              items: expect.objectContaining({
                properties: expect.objectContaining({
                  quote: { type: "string" },
                }),
              }),
            },
          },
        },
      });
    },
  );

  it("leaves citations that were never returned by search unchanged and excludes them from checking", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"要件","sectionIds":["returned","never-returned"],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "returned",
              documentTitle: "仕様書",
              documentKind: "specification",
              location: "1",
              body: "returned section",
            },
          ],
        },
      ]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [{ sectionIds: [] }],
    });
    expect(JSON.stringify(calls[1]?.input)).not.toContain("never-returned");
  });

  it("checks an accepted submit even when no item cites a returned section", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"要件","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "returned",
              documentTitle: "仕様書",
              documentKind: "specification",
              location: "1",
              body: "returned section",
            },
          ],
        },
      ]),
    ).resolves.toMatchObject({ kind: "submit" });
    expect(calls).toHaveLength(2);
    const checkCall = calls[1];
    if (!checkCall) throw new Error("missing check call");
    expect(
      JSON.parse(
        (checkCall.input as { messages: { content: string }[] }).messages[1]
          .content,
      ),
    ).toEqual({
      request:
        "依頼タイトル: 請求書の宛名を変更\n本文: 宛名を修正してください\nシステム: 請求",
      entries: [{ entry: 0, content: "要件" }],
      sections: [],
      citations: [],
    });
  });

  it.each([
    { name: "missing contradicting", response: '{"supported":[0]}' },
    {
      name: "non-integer contradicting",
      response: '{"contradicting":["0"],"supported":[0]}',
    },
    { name: "missing supported", response: '{"contradicting":[]}' },
    {
      name: "non-integer supported",
      response: '{"contradicting":[],"supported":["0"]}',
    },
  ])("rejects a citation check with $name", async ({ response }) => {
    const submit =
      '{"action":"submit","requirement":[{"content":"要件","sectionIds":["s1"],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai } = scriptedAi([submit, response]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "s1",
              documentTitle: "仕様書",
              documentKind: "specification",
              location: "1",
              body: "section",
            },
          ],
        },
      ]),
    ).rejects.toThrow("invalid draft check");
  });

  it("rejects a citation check stopped for length with the existing error", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"要件","sectionIds":["s1"],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai } = scriptedAiResults([
      { response: submit },
      {
        response: '{"contradicting":[],"supported":[0]}',
        choices: [{ finish_reason: "length" }],
      },
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "s1",
              documentTitle: "仕様書",
              documentKind: "specification",
              location: "1",
              body: "section",
            },
          ],
        },
      ]),
    ).rejects.toThrow("Workers AI stopped for length");
  });

  it("sends the exact contradiction check prompt and the drafting prohibition", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","requirement":[{"content":"宛名を変更する","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}',
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );

    await session.nextStep([]);
    await session.nextStep([
      {
        callId: "search-1-0",
        sections: [],
      },
    ]);

    expect(
      (calls[0]?.input as { messages: { content: string }[] } | undefined)
        ?.messages[0]?.content,
    ).toContain(
      "The request states what to change; document sections only describe the existing system and past changes. Never draft an entry that does what the request forbids or reports as the failure, even when a section describes it.",
    );
    expect(
      (calls[2]?.input as { messages: { content: string }[] } | undefined)
        ?.messages[0]?.content,
    ).toBe(
      [
        "You check drafted entries against a change request and cited document sections. Reply with exactly one JSON object and nothing else.",
        "contradicting lists the entry numbers whose content says the opposite of the request, or proposes doing something the request forbids, excludes or reports as the failure to be stopped, even as one of several alternatives. Judge this from the request only, never from the sections. An entry that adds detail, paraphrases, or is not mentioned in the request is not contradicting.",
        "supported lists objects with pair and quote for pairs whose cited section itself says what the entry says. Copy the sentence of the section that states the entry character for character as quote; an entry you cannot quote is not supported. Read each pair on its own. The same topic, feature, file or option name is not support, and neither is a record of a past change that does not say what the entry says. Leave the pair out when in doubt.",
      ].join("\n"),
    );
  });

  it("drops a drafted item that contradicts the request before saving it", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"保護された本番ブランチへ直接送信しない","sectionIds":[],"effortDays":null},{"content":"ブランチ保護を回避する","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai } = scriptedAi([submit, '{"contradicting":[1],"supported":[]}']);
    const session = new WorkersAiDraftingModel(ai).startSession({
      ...request,
      body: "保護された本番ブランチへ直接送信せず、ブランチ保護を維持してリリースしてください",
    });

    await expect(session.nextStep([])).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "保護された本番ブランチへ直接送信しない",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
      ],
    });
  });

  it("uses the full cited section body and removes unsupported citations", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"後半に記載された保管条件を満たす","sectionIds":["s1"],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const sectionBody = `${"前半 ".repeat(300)}後半に記載された保管条件を満たす`;
    const { ai, calls } = scriptedAi([
      submit,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "s1",
              documentTitle: "仕様書",
              documentKind: "specification",
              location: "1",
              body: sectionBody,
            },
          ],
        },
      ]),
    ).resolves.toEqual({
      kind: "submit",
      items: [
        {
          category: "requirement",
          content: "後半に記載された保管条件を満たす",
          sectionIds: [],
          quotes: {},
          effortDays: null,
        },
      ],
    });
    const checkCall = calls[1];
    if (!checkCall) throw new Error("missing check call");
    const checkUserContent = (
      checkCall.input as { messages: { content: string }[] }
    ).messages[1]?.content;
    expect(checkUserContent).toContain(sectionBody);
  });

  it("uses the gpt-oss chat-completions input and reads its drafting and check replies", async () => {
    const submitContent =
      '{"action":"submit","requirement":[{"content":"保管条件を確認する","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const checkContent = '{"contradicting":[],"supported":[]}';
    const { ai, calls } = scriptedAiResults([
      {
        choices: [
          {
            message: { role: "assistant", content: submitContent },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      },
      {
        choices: [
          {
            message: { role: "assistant", content: checkContent },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      },
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/openai/gpt-oss-120b",
    ).startSession(request);

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [{ content: "保管条件を確認する" }],
    });
    for (const [callIndex, call] of calls.entries()) {
      expect(call.model).toBe("@cf/openai/gpt-oss-120b");
      expect(call.input).toMatchObject({
        max_tokens: expect.any(Number),
        reasoning_effort: callIndex === 0 ? "low" : "medium",
        response_format: {
          type: "json_schema",
          json_schema: {
            name: expect.stringMatching(/^[A-Za-z0-9_-]+$/),
            schema: expect.any(Object),
          },
        },
      });
    }
  });

  it("caps request text and check prompts within the per-draft bounds", async () => {
    const prefix = `依頼タイトル: ${request.title}\n本文: `;
    const suffix = `\nシステム: ${request.systemLabel}`;
    const maximumLengthRequest = "x".repeat(
      11500 - prefix.length - suffix.length,
    );
    const submit =
      '{"action":"submit","requirement":[{"content":"保管条件を確認する","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession({
      ...request,
      body: maximumLengthRequest,
    });

    await session.nextStep([]);
    expect(calls).toHaveLength(2);
    const draftingCall = calls[0];
    const checkCall = calls[1];
    if (!draftingCall || !checkCall) throw new Error("missing model call");
    const draftingMessages = (
      draftingCall.input as { messages: { content: string }[] }
    ).messages;
    const checkMessages = (
      checkCall.input as { messages: { content: string }[] }
    ).messages;
    expect(draftingMessages[1]?.content.length).toBeLessThanOrEqual(11500);
    expect(checkMessages[1]?.content.length).toBeLessThanOrEqual(18000);
    expect(
      draftingMessages.reduce(
        (total, message) => total + message.content.length,
        0,
      ),
    ).toBeLessThanOrEqual(21000);
    expect(
      checkMessages.reduce(
        (total, message) => total + message.content.length,
        0,
      ),
    ).toBeLessThanOrEqual(18000);
  });

  it("splits citations across two check calls and keeps supported pairs from both", async () => {
    const submit = JSON.stringify({
      action: "submit",
      requirement: [
        ...Array.from({ length: 5 }, (_, itemIndex) => ({
          content: `保管条件${itemIndex + 1}を確認する`,
          sectionIds: [
            `section-${itemIndex * 2}`,
            `section-${itemIndex * 2 + 1}`,
          ],
          effortDays: null,
        })),
      ],
      affected_scope: [],
      test_viewpoint: [],
      estimate: [],
    });
    const { ai, calls } = scriptedAi([
      submit,
      JSON.stringify({
        contradicting: [],
        supported: Array.from({ length: 8 }, (_, pair) => ({
          pair,
          quote: `本文${pair}${"x".repeat(20)}`,
        })),
      }),
      JSON.stringify({
        supported: [8, 9].map((pair) => ({
          pair,
          quote: `本文${pair}${"x".repeat(20)}`,
        })),
      }),
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/openai/gpt-oss-120b",
    ).startSession(request);

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: Array.from({ length: 10 }, (_, index) => ({
            id: `section-${index}`,
            documentTitle: "仕様書",
            documentKind: "specification",
            location: String(index),
            body: `本文${index}${"x".repeat(2000)}`,
          })),
        },
      ]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [
        ...Array.from({ length: 5 }, (_, itemIndex) => ({
          sectionIds: [
            `section-${itemIndex * 2}`,
            `section-${itemIndex * 2 + 1}`,
          ],
          quotes: Object.fromEntries(
            [itemIndex * 2, itemIndex * 2 + 1].map((pair) => [
              `section-${pair}`,
              `本文${pair}${"x".repeat(20)}`,
            ]),
          ),
        })),
      ],
    });
    expect(calls).toHaveLength(3);
    const checkPayloads = calls.slice(1).map((call) => {
      const messages = (call.input as { messages: { content: string }[] })
        .messages;
      expect(
        messages.reduce((total, message) => total + message.content.length, 0),
      ).toBeLessThanOrEqual(18000);
      return JSON.parse(messages[1]?.content ?? "") as {
        request?: string;
        citations: { pair: number }[];
      };
    });
    expect(checkPayloads[0]).toHaveProperty("request");
    expect(checkPayloads[1]).not.toHaveProperty("request");
    const pairs = checkPayloads.flatMap((payload) =>
      payload.citations.map((citation) => citation.pair),
    );
    expect(new Set(pairs).size).toBe(pairs.length);
    expect(pairs).toEqual(Array.from({ length: 10 }, (_, index) => index));
    expect(
      calls.map(
        (call) =>
          (call.input as { reasoning_effort?: string }).reasoning_effort,
      ),
    ).toEqual(["low", "medium", "medium"]);
  });

  it("keeps at most two citations per drafted item", async () => {
    const sectionIds = Array.from(
      { length: 20 },
      (_, index) => `large-${index}`,
    );
    const submit = JSON.stringify({
      action: "submit",
      requirement: [
        { content: "保管条件を確認する", sectionIds, effortDays: null },
      ],
      affected_scope: [],
      test_viewpoint: [],
      estimate: [],
    });
    const { ai, calls } = scriptedAi([
      submit,
      JSON.stringify({
        contradicting: [],
        supported: Array.from({ length: 20 }, (_, pair) => ({
          pair,
          quote: `本文${pair}${"y".repeat(20)}`,
        })),
      }),
      JSON.stringify({
        supported: Array.from({ length: 20 }, (_, pair) => ({
          pair,
          quote: `本文${pair}${"y".repeat(20)}`,
        })),
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    const sections = sectionIds.map((id, index) => ({
      id,
      documentTitle: "仕様書",
      documentKind: "specification",
      location: String(index),
      body: `本文${index}${"y".repeat(2000)}`,
    }));
    const result = await session.nextStep([{ callId: "search-1-0", sections }]);
    expect(result).toMatchObject({
      kind: "submit",
      items: [{ sectionIds: ["large-0", "large-1"] }],
    });
    expect(calls).toHaveLength(2);
  });

  it("throws before checking when request and entries exceed the check budget", async () => {
    const submit = JSON.stringify({
      action: "submit",
      requirement: Array.from({ length: 12 }, (_, index) => ({
        content: `要件${index}${"z".repeat(1500)}`,
        sectionIds: [],
        effortDays: null,
      })),
      affected_scope: [],
      test_viewpoint: [],
      estimate: [],
    });
    const { ai, calls } = scriptedAi([submit]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI draft is too large to check",
    );
    expect(calls).toHaveLength(1);
  });

  it("throws when every item is listed as contradicting", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"矛盾する要件","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai } = scriptedAi([submit, '{"contradicting":[0],"supported":[]}']);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI drafted no item consistent with the request",
    );
  });

  it("keeps only the first two section ids of an item", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"保管条件を確認する","sectionIds":["s1","s2","s3"],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai } = scriptedAi([
      submit,
      JSON.stringify({
        contradicting: [],
        supported: [
          { pair: 0, quote: "s1 supporting sentence" },
          { pair: 1, quote: "s2 supporting sentence" },
        ],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            ...["s1", "s2", "s3"].map((id) => ({
              id,
              documentTitle: "仕様書",
              documentKind: "specification",
              location: id,
              body: `${id} supporting sentence`,
            })),
          ],
        },
      ]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [{ sectionIds: ["s1", "s2"] }],
    });
  });

  it("rejects gpt-oss drafting replies stopped for length or with null content", async () => {
    const cases = [
      {
        result: {
          choices: [
            {
              message: { role: "assistant", content: "{}" },
              finish_reason: "length",
            },
          ],
        },
        message: "Workers AI stopped for length",
      },
      {
        result: {
          choices: [
            {
              message: { role: "assistant", content: null },
              finish_reason: "stop",
            },
          ],
        },
        message: undefined,
      },
    ];
    for (const item of cases) {
      const { ai } = scriptedAiResults([item.result]);
      const session = new WorkersAiDraftingModel(
        ai,
        "@cf/openai/gpt-oss-120b",
      ).startSession(request);
      await expect(session.nextStep([])).rejects.toThrow(item.message);
    }
  });

  it("uses the gpt-oss request format by default for drafting and checking", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"保管条件を確認する","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(request);
    await session.nextStep([]);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.model).toBe("@cf/openai/gpt-oss-120b");
      expect(Object.keys(call.input as object).sort()).toEqual([
        "max_tokens",
        "messages",
        "reasoning_effort",
        "response_format",
      ]);
      expect(call.input).toMatchObject({
        response_format: {
          type: "json_schema",
          json_schema: {
            name: expect.any(String),
            schema: expect.any(Object),
          },
        },
      });
    }
    expect(
      (calls[0]?.input as { reasoning_effort?: string } | undefined)
        ?.reasoning_effort,
    ).toBe("low");
    expect(
      (calls[1]?.input as { reasoning_effort?: string } | undefined)
        ?.reasoning_effort,
    ).toBe("medium");
  });

  it("does not send reasoning effort to the llama model", async () => {
    const submit =
      '{"action":"submit","requirement":[{"content":"保管条件を確認する","sectionIds":[],"effortDays":null}],"affected_scope":[],"test_viewpoint":[],"estimate":[]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"contradicting":[],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/meta/llama-3.1-8b-instruct",
    ).startSession(request);

    await session.nextStep([]);

    expect(calls).toHaveLength(2);
    expect(
      calls.every(
        (call) =>
          !("reasoning_effort" in (call.input as Record<string, unknown>)),
      ),
    ).toBe(true);
  });
  it.each([
    {
      name: "verbatim",
      body: "A complete supported sentence appears here.",
      quote: "A complete supported sentence appears here.",
      kept: true,
    },
    {
      name: "changed character",
      body: "A complete supported sentence appears here.",
      quote: "A complete supported sentence appears hare.",
      kept: false,
    },
    {
      name: "heading only",
      body: "## A sufficiently long heading",
      quote: "## A sufficiently long heading",
      kept: false,
    },
    {
      name: "line break difference",
      body: "A complete supported\nsentence appears here.",
      quote: "A complete supported sentence appears here.",
      kept: true,
    },
  ])("verifies a $name citation quote", async ({ body, quote, kept }) => {
    const submit = JSON.stringify({
      action: "submit",
      requirement: [{ content: "要件", sectionIds: ["s1"], effortDays: null }],
      affected_scope: [],
      test_viewpoint: [],
      estimate: [],
    });
    const { ai } = scriptedAi([
      submit,
      JSON.stringify({ contradicting: [], supported: [{ pair: 0, quote }] }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
    );
    const result = await session.nextStep([
      {
        callId: "search-1-0",
        sections: [
          {
            id: "s1",
            documentTitle: "仕様書",
            documentKind: "specification",
            location: "1",
            body,
          },
        ],
      },
    ]);
    expect(result).toMatchObject({
      kind: "submit",
      items: [
        { sectionIds: kept ? ["s1"] : [], quotes: kept ? { s1: quote } : {} },
      ],
    });
  });
});
