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
const MIN_SECTION_CONTEXT_CHARACTERS = 4000;
const MAX_ASSISTANT_HISTORY_CHARACTERS = 1000;
const MAX_SECTION_BODY_CHARACTERS = 2000;
const CITATION_CHECK_SYSTEM_PROMPT =
  'You check citations. For each pair decide whether sectionText states something about the specific subject of entry. Sharing only a general word such as worker, log, token or branch is not enough. Reply with exactly one JSON object {"supported":[pair numbers that do]} and nothing else.';

const systemPrompt = [
  "You draft change-request items for a Japanese software maintenance team.",
  "Reply with exactly one JSON object and nothing else.",
  'To search the document sections, reply {"action":"search","queries":["keyword", ...]} with at most 8 short keywords.',
  'To submit the draft, reply {"action":"submit","requirement":[entry, ...],"affected_scope":[entry, ...],"test_viewpoint":[entry, ...],"estimate":[entry, ...]} where an entry is {"content":"Japanese text","sectionIds":["section id from the search results"],"effortDays":number or null}.',
  "requirement holds one requirement entry for every goal, completion condition and scope limit stated in the request, never merging two of them into one entry.",
  "affected_scope holds one entry for every file, workflow or behaviour the change touches. test_viewpoint holds one entry for every test viewpoint (behaviour to verify). estimate holds one estimate entry for every piece of work.",
  "Cite a section id only when the text of that section describes the subject of the entry, at most two per entry. Use an empty sectionIds array when no section does.",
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
  const entry = {
    type: "object",
    required: ["content", "sectionIds", "effortDays"],
    properties: {
      content: { type: "string" },
      sectionIds: { type: "array", items: { type: "string" }, maxItems: 2 },
      effortDays: { type: ["number", "null"] },
    },
  };
  return {
    type: "object",
    required: forceSubmit
      ? [
          "action",
          "requirement",
          "affected_scope",
          "test_viewpoint",
          "estimate",
        ]
      : ["action"],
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
      requirement: { type: "array", items: entry },
      affected_scope: { type: "array", items: entry },
      test_viewpoint: { type: "array", items: entry },
      estimate: { type: "array", items: entry },
    },
  };
}

function truncate(value: string, maximumCharacters: number): string {
  return value.slice(0, maximumCharacters);
}

export class WorkersAiDraftingModel implements DraftingModel {
  constructor(
    private readonly ai: WorkersAiBinding,
    private readonly model: string = WORKERS_AI_DRAFTING_MODEL,
  ) {}

  startSession(request: DraftingRequest): DraftingSession {
    const initialRequest = `依頼タイトル: ${request.title}\n本文: ${request.body}\nシステム: ${request.systemLabel ?? "未指定"}`;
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
          MIN_SECTION_CONTEXT_CHARACTERS,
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
        const input = {
          messages: currentMessages,
          max_tokens: MAX_OUTPUT_TOKENS,
          response_format: {
            type: "json_schema",
            json_schema: draftingSchema(forceSubmit),
          },
        };
        const runReply = async (replyInput: {
          messages: {
            role: "system" | "user" | "assistant";
            content: string;
          }[];
          max_tokens: number;
          response_format: unknown;
        }) => {
          const result = record(await this.ai.run(this.model, replyInput));
          const text =
            typeof result.response === "string"
              ? result.response
              : JSON.stringify(record(result.response ?? {}));
          const reply = record(jsonObjectOf(text));
          const choices = Array.isArray(result.choices) ? result.choices : [];
          const firstChoice = choices[0];
          if (
            typeof firstChoice === "object" &&
            firstChoice !== null &&
            !Array.isArray(firstChoice) &&
            (firstChoice as Record<string, unknown>).finish_reason === "length"
          )
            throw new Error("Workers AI stopped for length");
          const completionTokens =
            typeof result.usage === "object" &&
            result.usage !== null &&
            !Array.isArray(result.usage) &&
            typeof (result.usage as Record<string, unknown>)
              .completion_tokens === "number"
              ? ((result.usage as Record<string, unknown>)
                  .completion_tokens as number)
              : undefined;
          if (
            result.finish_reason === "length" ||
            (typeof completionTokens === "number" &&
              completionTokens >= MAX_OUTPUT_TOKENS)
          )
            throw new Error("Workers AI stopped for length");
          return { text, reply };
        };
        const itemsForSubmit = (reply: Record<string, unknown>) => {
          const categoryEntries = [
            ["requirement", reply.requirement],
            ["affected_scope", reply.affected_scope],
            ["test_viewpoint", reply.test_viewpoint],
            ["estimate", reply.estimate],
          ] as const;
          return categoryEntries.flatMap(([category, entries]) => {
            if (entries === undefined) return [];
            if (!Array.isArray(entries)) throw new Error("invalid submit");
            return entries.map((entry) =>
              proposal({ ...record(entry), category }),
            );
          });
        };
        const hasNonJapaneseRequirement = (
          items: ReturnType<typeof itemsForSubmit>,
        ) =>
          items.some(
            (item) =>
              item.category === "requirement" &&
              !/[\u3040-\u30ff\u4e00-\u9fff]/u.test(item.content),
          );
        let { text, reply } = await runReply(input);
        let items = reply.action === "submit" ? itemsForSubmit(reply) : [];
        if (reply.action === "submit" && hasNonJapaneseRequirement(items)) {
          const retry = await runReply(input);
          reply = retry.reply;
          text = retry.text;
          if (reply.action === "submit") {
            items = itemsForSubmit(reply);
            if (hasNonJapaneseRequirement(items))
              throw new Error("Workers AI submitted non-Japanese requirements");
          }
        }
        assistantHistory.push(truncate(text, MAX_ASSISTANT_HISTORY_CHARACTERS));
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
          const citationPairs = items.flatMap((item, itemIndex) =>
            item.sectionIds.flatMap((sectionId) => {
              if (!knownSections.has(sectionId)) return [];
              return [{ itemIndex, sectionId }];
            }),
          );
          if (citationPairs.length) {
            const checkReply = await runReply({
              messages: [
                { role: "system", content: CITATION_CHECK_SYSTEM_PROMPT },
                {
                  role: "user",
                  content: JSON.stringify(
                    citationPairs.map(({ itemIndex, sectionId }, pair) => ({
                      pair,
                      entry: items[itemIndex]?.content,
                      sectionText: truncate(
                        knownSections.get(sectionId)?.section.body ?? "",
                        700,
                      ),
                    })),
                  ),
                },
              ],
              max_tokens: MAX_OUTPUT_TOKENS,
              response_format: {
                type: "json_schema",
                json_schema: {
                  type: "object",
                  required: ["supported"],
                  properties: {
                    supported: { type: "array", items: { type: "integer" } },
                  },
                },
              },
            });
            if (
              !Array.isArray(checkReply.reply.supported) ||
              !checkReply.reply.supported.every((pair) =>
                Number.isInteger(pair),
              )
            )
              throw new Error("invalid citation check");
            const supported = new Set(checkReply.reply.supported);
            let pair = 0;
            items = items.map((item) => ({
              ...item,
              sectionIds: item.sectionIds.filter((sectionId) => {
                if (!knownSections.has(sectionId)) return true;
                const isSupported = supported.has(pair);
                pair += 1;
                return isSupported;
              }),
            }));
          }
          return { kind: "submit", items };
        }
        throw new Error("invalid drafting action");
      },
    };
  }
}
