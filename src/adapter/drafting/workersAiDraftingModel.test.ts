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
          items: {
            type: string;
            items: {
              type: string;
              properties: {
                category: { enum: string[] };
                content: { type: string };
                sectionIds: { type: string; items: { type: string } };
                effortDays: { type: string[] };
              };
            };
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
    expect(responseFormat.json_schema.properties.items.type).toBe("array");
    expect(responseFormat.json_schema.properties.items.items.type).toBe(
      "object",
    );
    expect(
      responseFormat.json_schema.properties.items.items.properties.category,
    ).toEqual({
      enum: ["requirement", "affected_scope", "test_viewpoint", "estimate"],
    });
    expect(
      responseFormat.json_schema.properties.items.items.properties.content,
    ).toEqual({ type: "string" });
    expect(
      responseFormat.json_schema.properties.items.items.properties.sectionIds,
    ).toEqual({ type: "array", items: { type: "string" } });
    expect(
      responseFormat.json_schema.properties.items.items.properties.effortDays,
    ).toEqual({ type: ["number", "null"] });
  });

  it("keeps multi-turn search context within the character budget without duplicating sections per call", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["一"]}',
      '{"action":"search","queries":["二"]}',
      '{"action":"search","queries":["三"]}',
      '{"action":"submit","items":[]}',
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
      '{"action":"submit","items":[]}',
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
    expect(responseFormat.json_schema.required).toContain("items");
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
    const cases: { name: string; reply: string; expected: DraftingStep }[] = [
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
        reply: 'はい。{"action":"submit","items":[]}',
        expected: { kind: "submit", items: [] },
      },
      {
        name: "submit keeps a validated proposal",
        reply:
          '{"action":"submit","items":[{"category":"affected_scope","content":"宛名の欄","sectionIds":["s1"],"effortDays":0.5}]}',
        expected: {
          kind: "submit",
          items: [
            {
              category: "affected_scope",
              content: "宛名の欄",
              sectionIds: ["s1"],
              effortDays: 0.5,
            },
          ],
        },
      },
    ];
    for (const item of cases) {
      const { ai } = scriptedAi([item.reply]);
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
        response: '{"action":"submit","items":[]}',
        expected: { kind: "submit", items: [] },
      },
      {
        name: "submit object response",
        response: { action: "submit", items: [] },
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
      '{"action":"submit","items":[{"category":"unknown","content":"x","sectionIds":[],"effortDays":null}]}',
      '{"action":"search","queries":"not a list"}',
    ];
    for (const reply of cases) {
      const { ai } = scriptedAi([reply]);
      const session = new WorkersAiDraftingModel(ai).startSession(request);
      await expect(session.nextStep([])).rejects.toThrow();
    }
  });

  it("calls the configured model with the conversation and returns search results to it", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","items":[]}',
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
});
