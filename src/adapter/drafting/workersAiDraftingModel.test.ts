import { describe, expect, it } from "vitest";
import type {
  DraftingSection,
  DraftingStep,
} from "../../domain/usecase/adapter-interface/draftingModel";
import {
  CONFLICT_CHECK_SYSTEM_PROMPT,
  GROUNDING_CHECK_SYSTEM_PROMPT,
  METHOD_CHECK_SYSTEM_PROMPT,
  methodCheckSchema,
} from "./draftingCheck";
import {
  type DraftingDrop,
  WorkersAiDraftingModel,
} from "./workersAiDraftingModel";

const request = {
  model: "unused-by-workers-ai",
  title: "請求書の宛名を変更",
  body: "宛名を修正してください",
  systemLabel: "請求",
};

const checkedSentence = "宛名を修正してください";

function legacyCheckOf(reply: unknown): Record<string, unknown> | undefined {
  let value: unknown = reply;
  if (typeof reply === "string") {
    try {
      value = JSON.parse(reply);
    } catch {
      return undefined;
    }
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "requestedOutcome" in value &&
    "verdicts" in value
  )
    return value as Record<string, unknown>;
  return undefined;
}

function expandChecks(replies: unknown[], sentence: string): unknown[] {
  return replies.flatMap((reply) => {
    const check = legacyCheckOf(reply);
    if (check === undefined) return [reply];
    const verdicts = check.verdicts as {
      entry: number;
      contradicting: boolean;
    }[];
    return [
      JSON.stringify({
        required: [{ sentence, state: "the address is corrected" }],
        entries: verdicts.map((verdict) => ({
          entry: verdict.entry,
          addedMethod: "",
          section: -1,
          quote: "",
          unwrittenTargets: [],
        })),
      }),
      JSON.stringify({
        entries: verdicts.map((verdict) => ({
          entry: verdict.entry,
          required: "the address is corrected",
          entrySays: "the address is corrected",
          conflict: verdict.contradicting,
        })),
      }),
      JSON.stringify(
        "supported" in check ? { supported: check.supported } : {},
      ),
    ];
  });
}

function scriptedAi(scripted: unknown[], sentence = checkedSentence) {
  const replies = expandChecks(scripted, sentence);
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

function fixedAi(replies: unknown[]) {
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

const validMethodReply = {
  required: [{ sentence: checkedSentence, state: "the address changes" }],
  entries: [
    {
      entry: 0,
      addedMethod: "",
      section: -1,
      quote: "",
      unwrittenTargets: [],
    },
  ],
};

const validConflictReply = {
  entries: [
    {
      entry: 0,
      required: "the address changes",
      entrySays: "the address changes",
      conflict: false,
    },
  ],
};

function expandCheckResults(results: unknown[]): unknown[] {
  return results.flatMap((result) => {
    if (typeof result !== "object" || result === null) return [result];
    const value = result as {
      choices?: { message?: { content?: unknown } }[];
      response?: unknown;
    };
    const content = value.choices?.[0]?.message?.content;
    if (content !== undefined) {
      return expandChecks([content], checkedSentence).map((reply) => ({
        ...value,
        choices: [
          {
            ...value.choices?.[0],
            message: { ...value.choices?.[0]?.message, content: reply },
          },
        ],
      }));
    }
    if (value.response !== undefined) {
      return expandChecks([value.response], checkedSentence).map((reply) => ({
        ...value,
        response: reply,
      }));
    }
    return [result];
  });
}

function inputAt(
  calls: { model: string; input: unknown }[],
  index: number,
): unknown {
  const call = calls[index];
  if (!call) throw new Error(`missing model call ${index}`);
  return call.input;
}

function scriptedAiResults(scripted: unknown[]) {
  const results = expandCheckResults(scripted);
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
  const noSectionSearch = async (): Promise<DraftingSection[]> => [];

  it("keeps a method stated in a found section and cites that section", async () => {
    const section = {
      id: "section-method",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The invoice address is selected from the dropdown.",
    };
    const { ai, calls } = fixedAi([
      JSON.stringify({ action: "search", queries: ["address"] }),
      JSON.stringify({
        action: "submit",
        requirement: [
          {
            content: "Change the invoice address",
            sectionIds: [],
            effortDays: null,
          },
        ],
      }),
      JSON.stringify({
        required: [{ sentence: checkedSentence, state: "the address changes" }],
        entries: [
          {
            entry: 0,
            addedMethod: "dropdown",
            section: 0,
            quote: section.body,
            unwrittenTargets: [],
          },
        ],
      }),
      JSON.stringify(validConflictReply),
      JSON.stringify({ supported: [] }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await session.nextStep([]);
    await expect(
      session.nextStep([{ callId: "search-1-0", sections: [section] }]),
    ).resolves.toMatchObject({
      items: [
        {
          content: "Change the invoice address",
          sectionIds: [section.id],
          quotes: { [section.id]: section.body },
        },
      ],
    });
    const methodCall = calls[2];
    if (!methodCall) throw new Error("missing method check call");
    const methodContent = (
      methodCall.input as { messages: { content: string }[] }
    ).messages[1]?.content;
    expect(JSON.parse(methodContent ?? "{}")).toMatchObject({
      sections: [{ section: 0, text: section.body }],
    });
  });

  it("drops a method that is written nowhere", async () => {
    const { ai } = fixedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          {
            content: "Change the invoice address using a dropdown",
            sectionIds: [],
            effortDays: null,
          },
        ],
      }),
      JSON.stringify({
        required: [{ sentence: checkedSentence, state: "the address changes" }],
        entries: [
          {
            entry: 0,
            addedMethod: "dropdown",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
        ],
      }),
      JSON.stringify(validConflictReply),
      JSON.stringify({ supported: [] }),
    ]);
    const drops: DraftingDrop[] = [];
    const session = new WorkersAiDraftingModel(ai, "model-a", (drop) =>
      drops.push(drop),
    ).startSession(request, noSectionSearch);

    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI drafted no item consistent with the request",
    );
    expect(drops).toContainEqual({
      category: "requirement",
      content: "Change the invoice address using a dropdown",
      reason: "names a way to make the change that the request does not name",
    });
  });

  it("retries a malformed check once and uses the second reply", async () => {
    const { ai, calls } = fixedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          {
            content: "Change the invoice address",
            sectionIds: [],
            effortDays: null,
          },
        ],
      }),
      "not json",
      JSON.stringify(validMethodReply),
      JSON.stringify(validConflictReply),
      JSON.stringify({ supported: [] }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [{ content: "Change the invoice address" }],
    });
    expect(calls).toHaveLength(5);
  });

  it("fails after two malformed check replies", async () => {
    const { ai, calls } = fixedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          {
            content: "Change the invoice address",
            sectionIds: [],
            effortDays: null,
          },
        ],
      }),
      "not json",
      "still not json",
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).rejects.toThrow("invalid draft check");
    expect(calls).toHaveLength(3);
  });

  it("removes a citation whose claim is not part of an estimate entry", async () => {
    const section = {
      id: "section-estimate",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The invoice address is displayed on the invoice.",
    };
    const { ai } = fixedAi([
      JSON.stringify({
        action: "submit",
        estimate: [
          {
            content: "Estimate the invoice address change",
            sectionIds: [section.id],
            effortDays: 2,
          },
        ],
      }),
      JSON.stringify(validMethodReply),
      JSON.stringify(validConflictReply),
      JSON.stringify({
        supported: [
          {
            pair: 0,
            claim: "unrelated feature",
            quote: section.body,
          },
        ],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(
      session.nextStep([{ callId: "search-1-0", sections: [section] }]),
    ).resolves.toMatchObject({
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("drops an affected scope with an unwritten target and keeps a written target", async () => {
    const section = {
      id: "section-screen",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The Admin screen shows the invoice address.",
    };
    const { ai } = fixedAi([
      JSON.stringify({ action: "search", queries: ["screen"] }),
      JSON.stringify({
        action: "submit",
        affected_scope: [
          {
            content: "Change the Admin screen",
            sectionIds: [],
            effortDays: null,
          },
          {
            content: "Change the Billing screen",
            sectionIds: [],
            effortDays: null,
          },
        ],
      }),
      JSON.stringify({
        required: [{ sentence: checkedSentence, state: "the address changes" }],
        entries: [
          {
            entry: 0,
            addedMethod: "",
            section: -1,
            quote: "",
            unwrittenTargets: ["Admin screen"],
          },
          {
            entry: 1,
            addedMethod: "",
            section: -1,
            quote: "",
            unwrittenTargets: ["Billing screen"],
          },
        ],
      }),
      JSON.stringify({
        entries: [
          {
            entry: 0,
            required: "the address changes",
            entrySays: "the address changes",
            conflict: false,
          },
          {
            entry: 1,
            required: "the address changes",
            entrySays: "the address changes",
            conflict: false,
          },
        ],
      }),
      JSON.stringify({ supported: [] }),
    ]);
    const drops: DraftingDrop[] = [];
    const session = new WorkersAiDraftingModel(ai, "model-a", (drop) =>
      drops.push(drop),
    ).startSession(request, noSectionSearch);

    await session.nextStep([]);
    await expect(
      session.nextStep([{ callId: "search-1-0", sections: [section] }]),
    ).resolves.toMatchObject({
      items: [{ content: "Change the Admin screen" }],
    });
    expect(drops).toContainEqual({
      category: "affected_scope",
      content: "Change the Billing screen",
      reason:
        "names a screen, report or data that is not written in the request or documents",
    });
  });

  it("keeps an affected scope whose names the documents word differently and drops an unwritten name", async () => {
    const section = {
      id: "bulk-delete-record",
      documentTitle: "Change record",
      documentKind: "change_record" as const,
      location: "1",
      body: "この改修では、一括削除のボタンだけでなく、処理ルート、確認モーダル、関連する JavaScript も取り除き、直接リクエストした場合も利用できないようにしています。",
    };
    const written =
      "受注一覧画面の一括削除ボタン、関連 JavaScript、削除処理のルートと確認モーダルを変更もしくは除去する。";
    const unwritten =
      "税額計算ロジックを実装しているサービスクラス（例: TaxCalculator）およびその呼び出し元である受注作成・更新フロー。";
    const answer = (entry: number, unwrittenTargets: string[]) => ({
      entry,
      addedMethod: "",
      section: -1,
      quote: "",
      unwrittenTargets,
    });
    const conflict = (entry: number) => ({
      entry,
      required: "the deletion is safe",
      entrySays: "the deletion is safe",
      conflict: false,
    });
    const { ai } = fixedAi([
      JSON.stringify({ action: "search", queries: ["bulk delete"] }),
      JSON.stringify({
        action: "submit",
        affected_scope: [written, unwritten].map((content) => ({
          content,
          sectionIds: [],
          effortDays: null,
        })),
      }),
      JSON.stringify({
        required: [
          { sentence: checkedSentence, state: "the deletion is safe" },
        ],
        entries: [
          answer(0, [
            "受注一覧画面",
            "一括削除ボタン",
            "関連 JavaScript",
            "削除処理のルート",
            "確認モーダル",
          ]),
          answer(1, ["TaxCalculator"]),
        ],
      }),
      JSON.stringify({ entries: [conflict(0), conflict(1)] }),
      JSON.stringify({ supported: [] }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      { ...request, body: `受注一覧から対象を選びます。${checkedSentence}` },
      noSectionSearch,
    );

    await session.nextStep([]);
    const result = await session.nextStep([
      { callId: "search-1-0", sections: [section] },
    ]);
    expect(
      result.kind === "submit" && result.items.map(({ content }) => content),
    ).toEqual([written]);
  });

  it("submits multiple separately categorized request sentences", async () => {
    const { ai } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          { content: "要件一", sectionIds: [], effortDays: null },
          { content: "要件二", sectionIds: [], effortDays: null },
        ],
        affected_scope: [
          { content: "範囲一", sectionIds: [], effortDays: null },
        ],
        test_viewpoint: [
          { content: "試験一", sectionIds: [], effortDays: null },
        ],
        estimate: [{ content: "見積一", sectionIds: [], effortDays: 1 }],
      }),
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false},{"entry":1,"conflictingClause":"","contradicting":false},{"entry":2,"conflictingClause":"","contradicting":false},{"entry":3,"conflictingClause":"","contradicting":false},{"entry":4,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );
    const result = await session.nextStep([]);
    expect(result).toMatchObject({
      kind: "submit",
      items: [
        { category: "requirement", content: "要件一" },
        { category: "requirement", content: "要件二" },
        { category: "affected_scope", content: "範囲一" },
        { category: "test_viewpoint", content: "試験一" },
        { category: "estimate", content: "見積一" },
      ],
    });
  });

  it("searches submitted items and selects a citation before checking them", async () => {
    const section = {
      id: "found-section",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The requested address must appear on the invoice.",
    };
    const { ai, calls } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          {
            content: "Show the address on the invoice",
            sectionIds: [],
            effortDays: null,
          },
        ],
      }),
      JSON.stringify({ selections: [{ entry: 0, sectionId: section.id }] }),
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: [
          {
            pair: 0,
            claim: "Show the address on the invoice",
            quote: section.body,
          },
        ],
      }),
    ]);
    const queries: string[] = [];
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      async (query) => {
        queries.push(query);
        return [section];
      },
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [
        { sectionIds: [section.id], quotes: { [section.id]: section.body } },
      ],
    });
    expect(queries).toHaveLength(1);
    expect(calls).toHaveLength(5);
    const checkCall = calls[4];
    if (!checkCall) throw new Error("missing check call");
    expect((checkCall.input as { max_tokens: number }).max_tokens).toBe(8000);
  });

  it("leaves an item uncited when citation selection explicitly returns none", async () => {
    const section = {
      id: "candidate-section",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The address is optional.",
    };
    const { ai } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          { content: "Change the address", sectionIds: [], effortDays: null },
        ],
      }),
      JSON.stringify({ selections: [{ entry: 0, sectionId: "none" }] }),
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: [],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      async () => [section],
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("retries unanswered citation selections once and then fails", async () => {
    const section = {
      id: "candidate-section",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The address is optional.",
    };
    const { ai } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          { content: "Change the address", sectionIds: [], effortDays: null },
        ],
      }),
      JSON.stringify({ selections: [] }),
      JSON.stringify({ selections: [] }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      async () => [section],
    );

    await expect(session.nextStep([])).rejects.toThrow(
      "incomplete citation selection",
    );
  });

  it("treats a section outside an entry's candidates as unanswered", async () => {
    const section = {
      id: "candidate-section",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "1",
      body: "The address is optional.",
    };
    const { ai } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          { content: "Change the address", sectionIds: [], effortDays: null },
        ],
      }),
      JSON.stringify({
        selections: [{ entry: 0, sectionId: "other-section" }],
      }),
      JSON.stringify({ selections: [{ entry: 0, sectionId: "none" }] }),
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: [],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      async () => [section],
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("does not make a citation selection call when item searches have no candidates", async () => {
    const { ai, calls } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          { content: "Change the address", sectionIds: [], effortDays: null },
        ],
      }),
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: [],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
    });
    expect(calls).toHaveLength(4);
  });

  it("uses gpt-oss-120b as the default model", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["test"]}',
    ]);
    await new WorkersAiDraftingModel(ai)
      .startSession(request, noSectionSearch)
      .nextStep([]);
    expect(calls[0].model).toBe("@cf/openai/gpt-oss-120b");
  });

  it("requests the drafting action schema on every normal call", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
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
            items: {
              type: string;
              properties: {
                content: { type: string };
                sectionIds: {
                  type: string;
                  items: { type: string };
                };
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
    expect(responseFormat.json_schema.properties.requirement).toMatchObject({
      type: "array",
      items: {
        type: "object",
        properties: {
          content: { type: "string" },
          sectionIds: { type: "array", items: { type: "string" } },
          effortDays: { type: ["number", "null"] },
        },
      },
    });
    expect(
      responseFormat.json_schema.properties.requirement.items.properties
        .sectionIds,
    ).toEqual({
      type: "array",
      items: { type: "string" },
    });
  });

  it("keeps more than two supported citations on a categorized item", async () => {
    const quote = "A complete supported sentence appears here.";
    const sectionIds = ["s1", "s2", "s3"];
    const { ai } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [{ content: "要件", sectionIds, effortDays: null }],
      }),
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: sectionIds.map((_, pair) => ({
          pair,
          claim: "要件",
          quote,
        })),
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );
    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: sectionIds.map((id) => ({
            id,
            documentTitle: "仕様書",
            documentKind: "specification",
            location: id,
            body: quote,
          })),
        },
      ]),
    ).resolves.toMatchObject({
      items: [
        {
          sectionIds,
          quotes: Object.fromEntries(sectionIds.map((id) => [id, quote])),
        },
      ],
    });
  });

  it("keeps the matching section in the model input when the request is long", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","items":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      {
        ...request,
        body: "宛名の変更の要件 ".repeat(1000),
      },
      noSectionSearch,
    );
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
      '{"action":"submit","items":[]}',
    ]);
    const prefix = `依頼タイトル: ${request.title}\n本文: `;
    const suffix = `\nシステム: ${request.systemLabel}`;
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      {
        ...request,
        body: "x".repeat(11500 - prefix.length - suffix.length),
      },
      noSectionSearch,
    );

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

  it("truncates the initial request to 6000 characters", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
    ]);
    const body = "x".repeat(12000);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      {
        ...request,
        body,
      },
      noSectionSearch,
    );
    await session.nextStep([]);
    const messages = (calls[0].input as { messages: { content: string }[] })
      .messages;
    expect(messages[1].content).toBe(
      `依頼タイトル: ${request.title}\n本文: ${body}\nシステム: ${request.systemLabel}`.slice(
        0,
        6000,
      ),
    );
  });

  it("rejects replies cut off at the output limit in every reply shape", async () => {
    const cases = [
      {
        name: "choices finish reason",
        result: {
          response: '{"action":"submit","items":[]}',
          choices: [{ finish_reason: "length" }],
        },
      },
      {
        name: "top-level finish reason",
        result: {
          response: '{"action":"submit","items":[]}',
          finish_reason: "length",
        },
      },
      {
        name: "completion token count",
        result: {
          response: '{"action":"submit","items":[]}',
          usage: { completion_tokens: 4000 },
        },
      },
    ];

    for (const item of cases) {
      const { ai } = scriptedAiResults([item.result]);
      const session = new WorkersAiDraftingModel(
        ai,
        "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      ).startSession(request, noSectionSearch);
      await expect(session.nextStep([])).rejects.toThrow();
    }
  });

  it("rejects incomplete JSON with a drafting reply error", async () => {
    const { ai } = scriptedAiResults([
      {
        response: '{"action":"submit","items":[]',
        choices: [{ finish_reason: "length" }],
        usage: { completion_tokens: 4000 },
      },
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    ).startSession(request, noSectionSearch);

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
              content: '{"action":"submit","items":[]',
            },
            finish_reason: "length",
          },
        ],
      },
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI stopped for length",
    );
  });

  it("accepts replies below the output limit when they stop or have no finish reason", async () => {
    const cases = [
      {
        name: "stop finish reason",
        result: {
          response: '{"action":"submit","items":[]}',
          choices: [{ finish_reason: "stop" }],
          usage: { completion_tokens: 3999 },
        },
      },
      {
        name: "no finish reason",
        result: {
          response: '{"action":"submit","items":[]}',
          usage: { completion_tokens: 3999 },
        },
      },
    ];

    for (const item of cases) {
      const { ai } = scriptedAiResults([item.result]);
      const session = new WorkersAiDraftingModel(ai).startSession(
        request,
        noSectionSearch,
      );
      await expect(session.nextStep([])).resolves.toEqual({
        kind: "submit",
        items: [],
      });
    }
  });

  it("submits an empty draft without an extra model turn", async () => {
    const { ai, calls } = scriptedAi(['{"action":"submit","items":[]}']);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await session.nextStep([]);

    expect(calls).toHaveLength(1);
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
      noSectionSearch,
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
      noSectionSearch,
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
      noSectionSearch,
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
        reply: 'はい。{"action":"submit","items":[]}',
        expected: { kind: "submit", items: [] },
        checkReply: undefined,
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
              quotes: { s1: "Supporting section body for address." },
              effortDays: 0.5,
            },
          ],
        },
        checkReply:
          '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[{"pair":0,"claim":"宛名の欄","quote":"Supporting section body for address."}]}',
      },
    ];
    for (const item of cases) {
      const { ai } = scriptedAi(
        item.checkReply === undefined
          ? [item.reply]
          : [
              '{"action":"search","queries":["address"]}',
              item.reply,
              item.checkReply,
            ],
      );
      const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
        request,
        noSectionSearch,
      );
      if (item.checkReply !== undefined) {
        await session.nextStep([
          {
            callId: "search-1-0",
            sections: [
              {
                id: "s1",
                documentTitle: "仕様書",
                documentKind: "specification",
                location: "1",
                body: "Supporting section body for address.",
              },
            ],
          },
        ]);
      }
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
        noSectionSearch,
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
      const session = new WorkersAiDraftingModel(ai).startSession(
        request,
        noSectionSearch,
      );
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
      noSectionSearch,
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

  it("accepts a non-Japanese requirement without retrying", async () => {
    const reply =
      '{"action":"submit","requirement":[{"content":"search-keyword","sectionIds":[],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      reply,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );
    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [{ category: "requirement", content: "search-keyword" }],
    });
    expect(calls).toHaveLength(4);
  });

  it("accepts Japanese requirements when another category has no Japanese characters", async () => {
    const reply =
      '{"action":"submit","items":[{"category":"requirement","content":"要件は日本語","sectionIds":[],"effortDays":null},{"category":"affected_scope","content":"README.md","sectionIds":[],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      reply,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false},{"entry":1,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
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
    expect(calls).toHaveLength(4);
  });

  it.each([
    {
      name: "string response",
      response: JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [
          { entry: 0, conflictingClause: "", contradicting: false },
          { entry: 1, conflictingClause: "", contradicting: false },
        ],
        supported: [
          { pair: 0, claim: "要件A", quote: "A".repeat(15) },
          { pair: 2, claim: "要件B", quote: "B".repeat(15) },
        ],
      }),
    },
    {
      name: "object response",
      response: {
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [
          { entry: 0, conflictingClause: "", contradicting: false },
          { entry: 1, conflictingClause: "", contradicting: false },
        ],
        supported: [
          { pair: 0, claim: "要件A", quote: "A".repeat(15) },
          { pair: 2, claim: "要件B", quote: "B".repeat(15) },
        ],
      },
    },
  ])(
    "checks returned citations once after an accepted submit with a $name",
    async ({ response }) => {
      const submit =
        '{"action":"submit","items":[{"category":"requirement","content":"要件A","sectionIds":["s1","s1b","missing"],"effortDays":null},{"category":"requirement","content":"要件B","sectionIds":["s2"],"effortDays":1}]}';
      const { ai, calls } = scriptedAi([submit, response]);
      const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
        request,
        noSectionSearch,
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
      expect(calls).toHaveLength(4);
      const checkInput = calls[3]?.input as {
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
          required: ["supported"],
          additionalProperties: false,
          properties: {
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
      '{"action":"submit","items":[{"category":"requirement","content":"要件","sectionIds":["returned","never-returned"],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
    );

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
    expect(JSON.stringify(calls[3]?.input)).not.toContain("never-returned");
  });

  it("checks an accepted submit even when no item cites a returned section", async () => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"要件","sectionIds":[],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
    );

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
    expect(calls).toHaveLength(4);
    const checkCall = calls[3];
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
    {
      name: "missing requested outcome",
      response:
        '{"verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    },
    {
      name: "missing verdicts",
      response:
        '{"requestedOutcome":"Keep the requested behavior.","supported":[]}',
    },
    {
      name: "malformed verdict",
      response:
        '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":"false"}],"supported":[]}',
    },
    {
      name: "missing supported",
      response:
        '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}]}',
    },
  ])("rejects a citation check with $name", async ({ response }) => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"要件","sectionIds":["s1"],"effortDays":null}]}';
    const { ai } = scriptedAi([submit, response]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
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
              body: "section",
            },
          ],
        },
      ]),
    ).rejects.toThrow("invalid draft check");
  });

  it("rejects a citation check stopped for length with the existing error", async () => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"要件","sectionIds":["s1"],"effortDays":null}]}';
    const { ai } = scriptedAiResults([
      { response: submit },
      {
        response:
          '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[0]}',
        choices: [{ finish_reason: "length" }],
      },
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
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
              body: "section",
            },
          ],
        },
      ]),
    ).rejects.toThrow("Workers AI stopped for length");
  });

  it("sends the method, conflict and grounding prompts in that order and the drafting instruction", async () => {
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      '{"action":"submit","items":[{"category":"requirement","content":"宛名を変更する","sectionIds":[],"effortDays":null}]}',
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await session.nextStep([]);
    await session.nextStep([{ callId: "search-1-0", sections: [] }]);

    expect(calls).toHaveLength(5);
    const messagesOf = (index: number) =>
      (inputAt(calls, index) as { messages: { content: string }[] }).messages;
    const systemOf = (index: number) => messagesOf(index)[0]?.content;
    expect(systemOf(0)).toContain(
      "Do not decide how to make the change. A test viewpoint states its expected result in the same direction as the request sentence.",
    );
    expect(systemOf(2)).toBe(METHOD_CHECK_SYSTEM_PROMPT);
    expect(systemOf(3)).toBe(CONFLICT_CHECK_SYSTEM_PROMPT);
    expect(systemOf(4)).toBe(GROUNDING_CHECK_SYSTEM_PROMPT);
    expect(
      (inputAt(calls, 2) as { response_format: unknown }).response_format,
    ).toEqual({ type: "json_schema", json_schema: methodCheckSchema });
  });

  it("drops a drafted item that contradicts the request before saving it", async () => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"保護された本番ブランチへ直接送信しない","sectionIds":[],"effortDays":null},{"category":"requirement","content":"保護された本番ブランチへ直接送信せず、ブランチ保護を回避する","sectionIds":[],"effortDays":null}]}';
    const { ai } = scriptedAi(
      [
        submit,
        '{"requestedOutcome":"Keep the protected branch and do not bypass its protection.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false},{"entry":1,"conflictingClause":"ブランチ保護を回避する","contradicting":true}],"supported":[]}',
      ],
      "保護された本番ブランチへ直接送信せず、ブランチ保護を維持してリリースしてください",
    );
    const session = new WorkersAiDraftingModel(ai).startSession(
      {
        ...request,
        body: "保護された本番ブランチへ直接送信せず、ブランチ保護を維持してリリースしてください",
      },
      noSectionSearch,
    );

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
      '{"action":"submit","items":[{"category":"requirement","content":"後半に記載された保管条件を満たす","sectionIds":["s1"],"effortDays":null}]}';
    const sectionBody = `${"前半 ".repeat(300)}後半に記載された保管条件を満たす`;
    const { ai, calls } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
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
    const checkCall = calls[3];
    if (!checkCall) throw new Error("missing check call");
    const checkUserContent = (
      checkCall.input as { messages: { content: string }[] }
    ).messages[1]?.content;
    expect(checkUserContent).toContain(sectionBody);
  });

  it("uses the gpt-oss chat-completions input and reads its drafting and check replies", async () => {
    const submitContent =
      '{"action":"submit","items":[{"category":"requirement","content":"保管条件を確認する","sectionIds":[],"effortDays":null}]}';
    const checkContent =
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}';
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
    ).startSession(request, noSectionSearch);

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
    const maximumLengthRequest = `${checkedSentence}${"x".repeat(
      11500 - prefix.length - suffix.length - checkedSentence.length,
    )}`;
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"保管条件を確認する","sectionIds":[],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      {
        ...request,
        body: maximumLengthRequest,
      },
      noSectionSearch,
    );

    await session.nextStep([]);
    expect(calls).toHaveLength(4);
    const draftingCall = calls[0];
    const checkCall = calls[3];
    if (!draftingCall || !checkCall) throw new Error("missing model call");
    const draftingMessages = (
      draftingCall.input as { messages: { content: string }[] }
    ).messages;
    const checkMessages = (
      checkCall.input as { messages: { content: string }[] }
    ).messages;
    expect(draftingMessages[1]?.content.length).toBeLessThanOrEqual(6000);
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
      items: [
        ...Array.from({ length: 5 }, (_, itemIndex) => ({
          category: "requirement",
          content: `保管条件${itemIndex + 1}を確認する`,
          sectionIds: [
            `section-${itemIndex * 2}`,
            `section-${itemIndex * 2 + 1}`,
          ],
          effortDays: null,
        })),
      ],
    });
    const { ai, calls } = scriptedAi([
      submit,
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: Array.from({ length: 5 }, (_, entry) => ({
          entry,
          conflictingClause: "",
          contradicting: false,
          unwrittenTargets: [],
        })),
        supported: Array.from({ length: 8 }, (_, pair) => ({
          pair,
          claim: `保管条件${Math.floor(pair / 2) + 1}を確認する`,
          quote: `本文${pair}${"x".repeat(20)}`,
        })),
      }),
      JSON.stringify({
        supported: [8, 9].map((pair) => ({
          pair,
          claim: `保管条件${Math.floor(pair / 2) + 1}を確認する`,
          quote: `本文${pair}${"x".repeat(20)}`,
        })),
      }),
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/openai/gpt-oss-120b",
    ).startSession(request, noSectionSearch);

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
    expect(calls).toHaveLength(5);
    const checkPayloads = calls.slice(3).map((call) => {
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
    ).toEqual(["low", "medium", "medium", "medium", "medium"]);
  });

  it("throws before checking when request and entries exceed the check budget", async () => {
    const submit = JSON.stringify({
      action: "submit",
      items: Array.from({ length: 12 }, (_, index) => ({
        category: "requirement",
        content: `要件${index}${"z".repeat(1500)}`,
        sectionIds: [],
        effortDays: null,
      })),
    });
    const { ai, calls } = scriptedAi([submit]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );
    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI draft is too large to check",
    );
    expect(calls).toHaveLength(1);
  });

  it("throws when every item is listed as contradicting", async () => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"矛盾する要件","sectionIds":[],"effortDays":null}]}';
    const { ai } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":true}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );
    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI drafted no item consistent with the request",
    );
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
      ).startSession(request, noSectionSearch);
      await expect(session.nextStep([])).rejects.toThrow(item.message);
    }
  });

  it("uses gpt-oss for drafting and checking", async () => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"保管条件を確認する","sectionIds":[],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(ai).startSession(
      request,
      noSectionSearch,
    );
    await session.nextStep([]);
    expect(calls).toHaveLength(4);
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
            name: "drafting_response",
            schema: { type: "object" },
          },
        },
      });
    }
  });

  it("does not send reasoning effort to the llama model", async () => {
    const submit =
      '{"action":"submit","items":[{"category":"requirement","content":"保管条件を確認する","sectionIds":[],"effortDays":null}]}';
    const { ai, calls } = scriptedAi([
      submit,
      '{"requestedOutcome":"Keep the requested behavior.","verdicts":[{"entry":0,"conflictingClause":"","contradicting":false}],"supported":[]}',
    ]);
    const session = new WorkersAiDraftingModel(
      ai,
      "@cf/meta/llama-3.1-8b-instruct",
    ).startSession(request, noSectionSearch);

    await session.nextStep([]);

    expect(calls).toHaveLength(4);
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
      items: [
        {
          category: "requirement",
          content: "要件",
          sectionIds: ["s1"],
          effortDays: null,
        },
      ],
    });
    const { ai } = scriptedAi([
      submit,
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: [{ pair: 0, claim: "要件", quote }],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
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

  it("does not support an estimate of two works with a claim of only one of them", async () => {
    const body =
      "税率や端数処理、金額の境界を確認するテストも追加されています。";
    const both = "税額計算ロジックの修正およびユニットテスト追加";
    const single = "ユニットテスト追加";
    const { ai } = scriptedAi([
      JSON.stringify({
        action: "submit",
        items: [both, single].map((content) => ({
          category: "estimate",
          content,
          sectionIds: ["s1"],
          effortDays: 1,
        })),
      }),
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [
          { entry: 0, conflictingClause: "", contradicting: false },
          { entry: 1, conflictingClause: "", contradicting: false },
        ],
        supported: [
          { pair: 0, claim: single, quote: body },
          { pair: 1, claim: single, quote: body },
        ],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "s1",
              documentTitle: "Change record",
              documentKind: "change_record",
              location: "1",
              body,
            },
          ],
        },
      ]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [
        { content: both, sectionIds: [], quotes: {} },
        { content: single, sectionIds: ["s1"], quotes: { s1: body } },
      ],
    });
  });

  it("does not support an object without a claim", async () => {
    const body = "A complete supported sentence appears here.";
    const submit = JSON.stringify({
      action: "submit",
      items: [
        {
          category: "requirement",
          content: "要件",
          sectionIds: ["s1"],
          effortDays: null,
        },
      ],
    });
    const { ai } = scriptedAi([
      submit,
      JSON.stringify({
        requestedOutcome: "Keep the requested behavior.",
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: false }],
        supported: [{ pair: 0, quote: body }],
      }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "s1",
              documentTitle: "Specification",
              documentKind: "specification",
              location: "1",
              body,
            },
          ],
        },
      ]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [{ sectionIds: [], quotes: {} }],
    });
  });

  it("uses a short section after a long section for the method check", async () => {
    const longBody = "L".repeat(18001);
    const shortBody = "The invoice address is selected from the dropdown.";
    const section = {
      id: "short-section",
      documentTitle: "Specification",
      documentKind: "specification" as const,
      location: "2",
      body: shortBody,
    };
    const submit = JSON.stringify({
      action: "submit",
      items: [
        {
          category: "requirement",
          content: "Change the invoice address using a dropdown",
          sectionIds: ["long-section", section.id],
          effortDays: null,
        },
      ],
    });
    const { ai, calls } = scriptedAi([
      submit,
      JSON.stringify({
        required: [{ sentence: checkedSentence, state: "the address changes" }],
        entries: [
          {
            entry: 0,
            addedMethod: "dropdown",
            section: 0,
            quote: shortBody,
            unwrittenTargets: [],
          },
        ],
      }),
      JSON.stringify({
        entries: [
          {
            entry: 0,
            required: "the address changes",
            entrySays: "the address changes",
            conflict: false,
          },
        ],
      }),
      JSON.stringify({ supported: [] }),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(
      session.nextStep([
        {
          callId: "search-1-0",
          sections: [
            {
              id: "long-section",
              documentTitle: "Specification",
              documentKind: "specification",
              location: "1",
              body: longBody,
            },
            section,
          ],
        },
      ]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [
        {
          sectionIds: [section.id],
          quotes: { [section.id]: shortBody },
        },
      ],
    });
    const methodCall = calls.find((call) =>
      (call.input as { messages?: { content: string }[] }).messages?.some(
        (message) => message.content === METHOD_CHECK_SYSTEM_PROMPT,
      ),
    );
    if (!methodCall) throw new Error("missing method check call");
    const methodMessages = methodCall.input as {
      messages: { content: string }[];
    };
    expect(JSON.parse(methodMessages.messages[1]?.content ?? "{}")).toEqual(
      expect.objectContaining({
        sections: [{ section: 0, text: shortBody }],
      }),
    );
  });

  it("does not retry an AI binding error", async () => {
    let calls = 0;
    const error = new Error("binding unavailable");
    const ai = {
      run: async () => {
        calls += 1;
        throw error;
      },
    };
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      noSectionSearch,
    );

    await expect(session.nextStep([])).rejects.toThrow(error.message);
    expect(calls).toBe(1);
  });

  it("drops an item that names a way to make the change unless a cited section states it", async () => {
    const section = {
      id: "s1",
      documentTitle: "仕様書",
      documentKind: "specification" as const,
      location: "1",
      body: "帳票の宛名欄はドロップダウンで選ぶ。",
    };
    const { ai, calls } = scriptedAi([
      '{"action":"search","queries":["宛名"]}',
      JSON.stringify({
        action: "submit",
        requirement: [
          {
            content: "宛名をテキストで直接入力する",
            sectionIds: [],
            effortDays: null,
          },
          { content: "宛名を一覧から選ぶ", sectionIds: [], effortDays: null },
        ],
        affected_scope: [
          {
            content: "帳票の宛名欄を変更する",
            sectionIds: ["s1"],
            effortDays: null,
          },
        ],
        test_viewpoint: [
          { content: "宛名の表示を確認する", sectionIds: [], effortDays: null },
        ],
        estimate: [{ content: "見積もる", sectionIds: [], effortDays: 1 }],
      }),
      JSON.stringify({
        required: [
          {
            sentence: "宛名を修正してください",
            state: "the name is corrected",
          },
        ],
        entries: [
          {
            entry: 0,
            addedMethod: "テキストで直接入力",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
          {
            entry: 1,
            addedMethod: "",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
          {
            entry: 2,
            addedMethod: "ドロップダウン",
            section: 0,
            quote: "帳票の宛名欄はドロップダウンで選ぶ。",
            unwrittenTargets: [],
          },
          {
            entry: 3,
            addedMethod: "確認",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
          {
            entry: 4,
            addedMethod: "",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
        ],
      }),
      JSON.stringify({
        entries: [0, 1, 2, 3, 4].map((entry) => ({
          entry,
          required: "the name is corrected",
          entrySays: "the name is corrected",
          conflict: false,
        })),
      }),
      JSON.stringify({ supported: [] }),
    ]);
    const drops: DraftingDrop[] = [];
    const session = new WorkersAiDraftingModel(ai, "model-a", (drop) =>
      drops.push(drop),
    ).startSession(request, noSectionSearch);

    await session.nextStep([]);
    await expect(
      session.nextStep([{ callId: "search-1-0", sections: [section] }]),
    ).resolves.toMatchObject({
      kind: "submit",
      items: [
        { category: "requirement", content: "宛名を一覧から選ぶ" },
        { category: "affected_scope", content: "帳票の宛名欄を変更する" },
        { category: "test_viewpoint", content: "宛名の表示を確認する" },
        { category: "estimate", content: "見積もる" },
      ],
    });
    expect(calls).toHaveLength(5);
    expect(drops).toEqual([
      {
        category: "requirement",
        content: "宛名をテキストで直接入力する",
        reason: "names a way to make the change that the request does not name",
      },
    ]);
  });

  it("checks the request sentence that names a quoted test and drops the items that conflict with it", async () => {
    const body = "宛名を修正してください。「宛名の変更」テストが成功すること。";
    const quotedSentence = "「宛名の変更」テストが成功すること。";
    const { ai, calls } = scriptedAi([
      JSON.stringify({
        action: "submit",
        requirement: [
          { content: "宛名を変更する", sectionIds: [], effortDays: null },
          { content: "宛名を変更しない", sectionIds: [], effortDays: null },
        ],
      }),
      JSON.stringify({
        required: [
          {
            sentence: "宛名を修正してください",
            state: "the name is corrected",
          },
          { sentence: quotedSentence, state: "the rename test passes" },
        ],
        entries: [
          {
            entry: 0,
            addedMethod: "",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
          {
            entry: 1,
            addedMethod: "",
            section: -1,
            quote: "",
            unwrittenTargets: [],
          },
        ],
      }),
      JSON.stringify({
        entries: [
          {
            entry: 0,
            required: "the rename test passes",
            entrySays: "the name is changed",
            conflict: false,
          },
          {
            entry: 1,
            required: "the rename test passes",
            entrySays: "the name is not changed",
            conflict: true,
          },
        ],
      }),
      JSON.stringify({ supported: [] }),
    ]);
    const drops: DraftingDrop[] = [];
    const session = new WorkersAiDraftingModel(ai, "model-a", (drop) =>
      drops.push(drop),
    ).startSession({ ...request, body }, noSectionSearch);

    await expect(session.nextStep([])).resolves.toMatchObject({
      kind: "submit",
      items: [{ category: "requirement", content: "宛名を変更する" }],
    });
    const conflictMessages = (
      inputAt(calls, 2) as { messages: { content: string }[] }
    ).messages;
    const conflictInput = JSON.parse(conflictMessages[1]?.content ?? "") as {
      sentence: string;
    };
    expect(conflictInput.sentence).toBe(quotedSentence);
    expect(drops).toEqual([
      {
        category: "requirement",
        content: "宛名を変更しない",
        reason: "conflicts with the state the request requires",
      },
    ]);
  });

  it("rejects a method or conflict check whose answers do not match the request and entries", async () => {
    const submit = JSON.stringify({
      action: "submit",
      requirement: [
        { content: "宛名を変更する", sectionIds: [], effortDays: null },
        { content: "宛名を保存する", sectionIds: [], effortDays: null },
      ],
    });
    const methodEntries = [
      {
        entry: 0,
        addedMethod: "",
        section: -1,
        quote: "",
        unwrittenTargets: [],
      },
      {
        entry: 1,
        addedMethod: "",
        section: -1,
        quote: "",
        unwrittenTargets: [],
      },
    ];
    const conflictEntries = [0, 1].map((entry) => ({
      entry,
      required: "the name is corrected",
      entrySays: "the name is corrected",
      conflict: false,
    }));
    const cases = [
      {
        name: "a required sentence that the request does not contain",
        method: {
          required: [{ sentence: "存在しない文", state: "x" }],
          entries: methodEntries,
        },
        conflict: { entries: conflictEntries },
      },
      {
        name: "a method answer for one entry only",
        method: {
          required: [{ sentence: "宛名を修正してください", state: "x" }],
          entries: [methodEntries[0]],
        },
        conflict: { entries: conflictEntries },
      },
      {
        name: "a conflict answer that repeats an entry",
        method: {
          required: [{ sentence: "宛名を修正してください", state: "x" }],
          entries: methodEntries,
        },
        conflict: { entries: [conflictEntries[0], conflictEntries[0]] },
      },
    ];
    for (const testCase of cases) {
      const { ai } = scriptedAi([
        submit,
        JSON.stringify(testCase.method),
        JSON.stringify(testCase.conflict),
        JSON.stringify({ supported: [] }),
      ]);
      const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
        request,
        noSectionSearch,
      );
      await expect(session.nextStep([]), testCase.name).rejects.toThrow(
        "invalid draft check",
      );
    }
  });

  it("stops a draft at the call limit before the next model call", async () => {
    const section = {
      id: "s",
      documentTitle: "仕様書",
      documentKind: "specification" as const,
      location: "1",
      body: "本文",
    };
    const items = Array.from({ length: 12 }, (_, index) => ({
      category: "requirement",
      content: `要件${index}${"a".repeat(9000)}`,
      sectionIds: [],
      effortDays: null,
    }));
    const { ai, calls } = scriptedAi([
      JSON.stringify({ action: "submit", items }),
      ...Array.from({ length: 10 }, (_, entry) =>
        JSON.stringify({ selections: [{ entry, sectionId: "none" }] }),
      ),
    ]);
    const session = new WorkersAiDraftingModel(ai, "model-a").startSession(
      request,
      async () => [section],
    );

    await expect(session.nextStep([])).rejects.toThrow(
      "Workers AI draft exceeded call limit",
    );
    expect(calls).toHaveLength(11);
  });
});
