import type {
  DraftingModel,
  DraftingRequest,
  DraftingSearchResult,
  DraftingSession,
  DraftingStep,
} from "../../domain/usecase/adapter-interface/draftingModel";
import { proposal, record, string } from "./draftingProposal";

export type WorkersAiBinding = {
  run(model: string, input: unknown): Promise<unknown>;
};

export const WORKERS_AI_DRAFTING_MODEL =
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MAX_OUTPUT_TOKENS = 4000;
const MAX_CONTEXT_CHARACTERS = 16000;
const MAX_INITIAL_REQUEST_CHARACTERS = 6000;
const MAX_ASSISTANT_HISTORY_CHARACTERS = 1000;
const MAX_SECTION_BODY_CHARACTERS = 2000;

const systemPrompt = [
  "You draft change-request items for a Japanese software maintenance team.",
  "Reply with exactly one JSON object and nothing else.",
  'To search the document sections, reply {"action":"search","queries":["keyword", ...]} with at most 8 short keywords.',
  'To submit the draft, reply {"action":"submit","items":[{"category":"requirement|affected_scope|test_viewpoint|estimate","content":"Japanese text","sectionIds":["section id from the search results"],"effortDays":number or null}]}.',
  "Submit at least one item for each of the four categories.",
  "Give every item the section ids of the search results that support it.",
  "Search with short words likely to appear in the documents, including product terms in English and Japanese, not source code identifiers.",
  "Search at most three times, then submit the draft.",
  "Never invent section ids. Only cite section ids that appeared in the search results. Write item content in Japanese.",
].join("\n");

function jsonObjectOf(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("invalid drafting reply");
  return JSON.parse(text.slice(start, end + 1));
}

function draftingSchema(forceSubmit: boolean) {
  return {
    type: "object",
    required: forceSubmit ? ["action", "items"] : ["action"],
    properties: {
      action: {
        type: "string",
        enum: forceSubmit ? ["submit"] : ["search", "submit"],
      },
      queries: {
        type: "array",
        items: { type: "string" },
        maxItems: 8,
      },
      items: {
        type: "array",
        items: {
          type: "object",
          required: ["category", "content", "sectionIds", "effortDays"],
          properties: {
            category: {
              enum: [
                "requirement",
                "affected_scope",
                "test_viewpoint",
                "estimate",
              ],
            },
            content: { type: "string" },
            sectionIds: { type: "array", items: { type: "string" } },
            effortDays: { type: ["number", "null"] },
          },
        },
      },
    },
  };
}

function truncate(value: string, maximumCharacters: number): string {
  return value.slice(0, maximumCharacters);
}

export class WorkersAiDraftingModel implements DraftingModel {
  readonly honorsRequestModel = false;

  constructor(
    private readonly ai: WorkersAiBinding,
    private readonly model: string = WORKERS_AI_DRAFTING_MODEL,
  ) {}

  startSession(request: DraftingRequest): DraftingSession {
    const initialRequest = truncate(
      `依頼タイトル: ${request.title}\n本文: ${request.body}\nシステム: ${request.systemLabel ?? "未指定"}`,
      MAX_INITIAL_REQUEST_CHARACTERS,
    );
    const assistantHistory: string[] = [];
    const knownSections = new Map<
      string,
      { callId: string; section: DraftingSearchResult["sections"][number] }
    >();
    const sectionTurnIds: string[][] = [];
    const messages: {
      role: "system" | "user" | "assistant";
      content: string;
    }[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: initialRequest },
    ];
    let searchTurn = 0;
    return {
      nextStep: async (
        results: DraftingSearchResult[],
      ): Promise<DraftingStep> => {
        const currentTurnIds: string[] = [];
        for (const result of results) {
          for (const section of result.sections) {
            if (!knownSections.has(section.id)) {
              knownSections.set(section.id, { callId: result.callId, section });
            }
            if (!currentTurnIds.includes(section.id)) {
              currentTurnIds.push(section.id);
            }
          }
        }
        if (currentTurnIds.length) sectionTurnIds.push(currentTurnIds);
        const sectionIdsByTurn = sectionTurnIds.map((ids) =>
          ids.filter((id) => knownSections.has(id)),
        );
        const representedTurnIds = new Set<string>();
        const turnRepresentatives = sectionIdsByTurn.flatMap((ids) => {
          const representative = ids.find((id) => !representedTurnIds.has(id));
          if (representative) representedTurnIds.add(representative);
          return representative ? [representative] : [];
        });
        const orderedSectionIds = [
          ...turnRepresentatives,
          ...sectionIdsByTurn.flatMap((ids) => ids),
        ];
        const sectionCandidates = [
          ...new Set(orderedSectionIds),
          ...[...knownSections.keys()].filter(
            (id) => !orderedSectionIds.includes(id),
          ),
        ];
        const [systemMessage, userMessage] = messages;
        if (!systemMessage || !userMessage) throw new Error("invalid session");
        const baseMessages = [
          systemMessage,
          userMessage,
          ...assistantHistory.map((content) => ({
            role: "assistant" as const,
            content,
          })),
        ];
        const baseCharacters = baseMessages.reduce(
          (total, message) => total + message.content.length,
          0,
        );
        const availableCharacters = Math.max(
          0,
          MAX_CONTEXT_CHARACTERS - baseCharacters - "検索結果: ".length,
        );
        const selectedSections: {
          callId: string;
          section: DraftingSearchResult["sections"][number];
        }[] = [];
        let context = "";
        for (const sectionId of sectionCandidates) {
          const candidate = knownSections.get(sectionId);
          if (!candidate) continue;
          const section = {
            ...candidate.section,
            body: truncate(candidate.section.body, MAX_SECTION_BODY_CHARACTERS),
          };
          const candidateContext = JSON.stringify([
            ...selectedSections.map((selected) => ({
              callId: selected.callId,
              section: selected.section,
            })),
            { callId: candidate.callId, section },
          ]);
          if (candidateContext.length > availableCharacters) {
            let lower = 0;
            let upper = section.body.length;
            let fittingBody = "";
            while (lower <= upper) {
              const middle = Math.floor((lower + upper) / 2);
              const candidateBodyContext = JSON.stringify([
                ...selectedSections.map((selected) => ({
                  callId: selected.callId,
                  section: selected.section,
                })),
                {
                  callId: candidate.callId,
                  section: { ...section, body: section.body.slice(0, middle) },
                },
              ]);
              if (candidateBodyContext.length <= availableCharacters) {
                fittingBody = section.body.slice(0, middle);
                lower = middle + 1;
              } else {
                upper = middle - 1;
              }
            }
            if (!selectedSections.length && !fittingBody.length) {
              const emptyBodyContext = JSON.stringify([
                {
                  callId: candidate.callId,
                  section: { ...section, body: "" },
                },
              ]);
              if (emptyBodyContext.length > availableCharacters) continue;
            } else if (!fittingBody.length) {
              continue;
            }
            section.body = fittingBody;
          }
          selectedSections.push({ callId: candidate.callId, section });
          context = JSON.stringify(
            selectedSections.map((selected) => ({
              callId: selected.callId,
              section: selected.section,
            })),
          );
        }
        const noSectionsReturned =
          results.length > 0 &&
          results.every((result) => result.sections.length === 0);
        const forceSubmit = searchTurn >= 3;
        const currentMessages = [...baseMessages];
        if (selectedSections.length) {
          currentMessages.push({
            role: "user",
            content: `検索結果: ${context}`,
          });
        } else if (noSectionsReturned) {
          currentMessages.push({
            role: "user",
            content:
              "検索結果: 前回の検索はどのセクションにも一致しませんでした。別の短いキーワードで検索してください。",
          });
        }
        const result = record(
          await this.ai.run(this.model, {
            messages: currentMessages,
            max_tokens: MAX_OUTPUT_TOKENS,
            response_format: {
              type: "json_schema",
              json_schema: draftingSchema(forceSubmit),
            },
          }),
        );
        const text =
          typeof result.response === "string"
            ? result.response
            : JSON.stringify(record(result.response ?? {}));
        assistantHistory.push(truncate(text, MAX_ASSISTANT_HISTORY_CHARACTERS));
        const reply = record(jsonObjectOf(text));
        if (reply.action === "search") {
          if (!Array.isArray(reply.queries)) throw new Error("invalid search");
          const queries = reply.queries.map(string);
          searchTurn += 1;
          return {
            kind: "search",
            searches: queries.slice(0, 8).map((query, index) => ({
              callId: `search-${searchTurn}-${index}`,
              query,
            })),
          };
        }
        if (reply.action === "submit") {
          if (!Array.isArray(reply.items)) throw new Error("invalid submit");
          return { kind: "submit", items: reply.items.map(proposal) };
        }
        throw new Error("invalid drafting action");
      },
    };
  }
}
