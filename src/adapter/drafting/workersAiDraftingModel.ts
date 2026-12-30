import { isCitableQuote } from "../../domain/entity/sectionText";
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

export const WORKERS_AI_DRAFTING_MODEL = "@cf/openai/gpt-oss-120b";
const GPT_OSS_MODEL = "@cf/openai/gpt-oss-120b";
const MAX_OUTPUT_TOKENS = 4000;
const MAX_MODEL_CALLS_PER_DRAFT = 7;
const MAX_REQUEST_CHARACTERS = 11500;
const MAX_CHECK_PROMPT_CHARACTERS = 18000;
const MAX_CONTEXT_CHARACTERS = 16000;
const MIN_SECTION_CONTEXT_CHARACTERS = 4000;
const MAX_ASSISTANT_HISTORY_CHARACTERS = 1000;
const MAX_SECTION_BODY_CHARACTERS = 2000;
const CITATION_CHECK_SYSTEM_PROMPT = [
  "You check drafted entries against a change request and cited document sections. Reply with exactly one JSON object and nothing else.",
  "contradicting lists the entry numbers whose content says the opposite of the request, or proposes doing something the request forbids, excludes or reports as the failure to be stopped, even as one of several alternatives. Judge this from the request only, never from the sections. An entry that adds detail, paraphrases, or is not mentioned in the request is not contradicting.",
  "supported lists objects with pair and quote for pairs whose cited section itself says what the entry says. Copy the sentence of the section that states the entry character for character as quote; an entry you cannot quote is not supported. Read each pair on its own. The same topic, feature, file or option name is not support, and neither is a record of a past change that does not say what the entry says. Leave the pair out when in doubt.",
].join("\n");

const systemPrompt = [
  "You draft change-request items for a Japanese software maintenance team.",
  "Reply with exactly one JSON object and nothing else.",
  'To search the document sections, reply {"action":"search","queries":["keyword", ...]} with at most 8 short keywords.',
  'To submit the draft, reply {"action":"submit","requirement":[entry, ...],"affected_scope":[entry, ...],"test_viewpoint":[entry, ...],"estimate":[entry, ...]} where an entry is {"content":"Japanese text","sectionIds":["section id from the search results"],"effortDays":number or null}.',
  "requirement holds one requirement entry for every goal, completion condition and scope limit stated in the request, never merging two of them into one entry.",
  "affected_scope holds one entry for every file, workflow or behaviour the change touches. test_viewpoint holds one entry for every test viewpoint (behaviour to verify). estimate holds one estimate entry for every piece of work.",
  "Cite a section id only when the text of that section describes the subject of the entry, at most two per entry. Use an empty sectionIds array when no section does.",
  "The request states what to change; document sections only describe the existing system and past changes. Never draft an entry that does what the request forbids or reports as the failure, even when a section describes it.",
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

const supportedSchema = {
  type: "array",
  items: {
    type: "object",
    required: ["pair", "quote"],
    properties: { pair: { type: "integer" }, quote: { type: "string" } },
  },
};

function validSupported(
  value: unknown,
): value is { pair: number; quote: string }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        Number.isInteger(entry.pair) &&
        typeof entry.quote === "string",
    )
  );
}

const checkSchema = {
  type: "object",
  required: ["contradicting", "supported"],
  properties: {
    contradicting: { type: "array", items: { type: "integer" } },
    supported: supportedSchema,
  },
};

function modelInput(
  model: string,
  messages: { role: "system" | "user" | "assistant"; content: string }[],
  schema: Record<string, unknown>,
  reasoningEffort: "low" | "medium" = "low",
) {
  const isGptOss = model === GPT_OSS_MODEL;
  const responseFormat = isGptOss
    ? {
        type: "json_schema",
        json_schema: { name: "drafting_response", schema },
      }
    : { type: "json_schema", json_schema: schema };
  return isGptOss
    ? {
        messages,
        max_tokens: MAX_OUTPUT_TOKENS,
        reasoning_effort: reasoningEffort,
        response_format: responseFormat,
      }
    : {
        messages,
        max_tokens: MAX_OUTPUT_TOKENS,
        response_format: responseFormat,
      };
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
    const requestPrefix = `依頼タイトル: ${request.title}\n本文: `;
    const requestSuffix = `\nシステム: ${request.systemLabel ?? "未指定"}`;
    const completeRequest = `${requestPrefix}${request.body}${requestSuffix}`;
    const initialRequest = completeRequest;
    const assistantHistory: string[] = [];
    const knownSections = new Map<
      string,
      { callId: string; section: DraftingSearchResult["sections"][number] }
    >();
    const sectionTurnIds: string[][] = [];
    let modelCallCount = 0;
    const messages: [
      { role: "system"; content: string },
      { role: "user"; content: string },
    ] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: initialRequest },
    ];
    let searchTurn = 0;
    return {
      nextStep: async (
        results: DraftingSearchResult[],
      ): Promise<DraftingStep> => {
        if (initialRequest.length > MAX_REQUEST_CHARACTERS)
          throw new Error("Workers AI request is too long to draft");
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
          ...sectionIdsByTurn.flat(),
        ];
        const sectionCandidates = [
          ...new Set(orderedSectionIds),
          ...[...knownSections.keys()].filter(
            (id) => !orderedSectionIds.includes(id),
          ),
        ];
        const [systemMessage, userMessage] = messages;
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
        const input = modelInput(
          this.model,
          currentMessages,
          draftingSchema(forceSubmit),
        );
        const runReply = async (replyInput: {
          messages: {
            role: "system" | "user" | "assistant";
            content: string;
          }[];
          max_tokens: number;
          response_format: unknown;
          reasoning_effort?: string;
        }) => {
          if (modelCallCount >= MAX_MODEL_CALLS_PER_DRAFT)
            throw new Error("Workers AI draft exceeded call limit");
          modelCallCount += 1;
          const result = record(await this.ai.run(this.model, replyInput));
          const choices = Array.isArray(result.choices) ? result.choices : [];
          const firstChoice = choices[0];
          const firstChoiceRecord =
            typeof firstChoice === "object" &&
            firstChoice !== null &&
            !Array.isArray(firstChoice)
              ? (firstChoice as Record<string, unknown>)
              : undefined;
          const isGptOss = this.model === GPT_OSS_MODEL;
          if (isGptOss && firstChoiceRecord?.finish_reason === "length")
            throw new Error("Workers AI stopped for length");
          const message =
            isGptOss &&
            typeof firstChoiceRecord?.message === "object" &&
            firstChoiceRecord.message !== null &&
            !Array.isArray(firstChoiceRecord.message)
              ? (firstChoiceRecord.message as Record<string, unknown>)
              : undefined;
          const text =
            message !== undefined
              ? message.content
              : typeof result.response === "string"
                ? result.response
                : JSON.stringify(record(result.response ?? {}));
          if (typeof text !== "string")
            throw new Error("invalid drafting reply");
          const reply = record(jsonObjectOf(text));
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
            firstChoiceRecord?.finish_reason === "length" ||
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
            return entries.map((entry) => {
              const entryRecord = record(entry);
              const sectionIds = entryRecord.sectionIds;
              return proposal({
                ...entryRecord,
                sectionIds: Array.isArray(sectionIds)
                  ? sectionIds.slice(0, 2)
                  : sectionIds,
                category,
                quotes: {},
              });
            });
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
          if (forceSubmit) throw new Error("invalid drafting action");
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
          if (!items.length) {
            return { kind: "submit", items };
          }
          const citationPairs = items.flatMap((item, itemIndex) =>
            item.sectionIds.flatMap((sectionId) =>
              knownSections.has(sectionId) ? [{ itemIndex, sectionId }] : [],
            ),
          );
          const entries = items.map((item, entry) => ({
            entry,
            content: item.content,
          }));
          const buildPayload = (
            includeRequest: boolean,
            selectedPairs: {
              pair: number;
              itemIndex: number;
              sectionId: string;
            }[],
          ) => {
            const sectionIds = [
              ...new Set(selectedPairs.map((pair) => pair.sectionId)),
            ];
            const sections = sectionIds.map((sectionId, section) => ({
              section,
              text: knownSections.get(sectionId)?.section.body ?? "",
            }));
            const sectionNumbers = new Map(
              sectionIds.map((sectionId, section) => [sectionId, section]),
            );
            const citations = selectedPairs.map((pair) => ({
              pair: pair.pair,
              entry: pair.itemIndex,
              section: sectionNumbers.get(pair.sectionId),
            }));
            return {
              ...(includeRequest ? { request: initialRequest } : {}),
              entries: includeRequest
                ? entries
                : [...new Set(selectedPairs.map((pair) => pair.itemIndex))].map(
                    (entry) => entries[entry],
                  ),
              sections,
              citations,
            };
          };
          const checkMessages = (payload: unknown) => [
            { role: "system" as const, content: CITATION_CHECK_SYSTEM_PROMPT },
            { role: "user" as const, content: JSON.stringify(payload) },
          ];
          const checkCharacterCount = (payload: unknown) =>
            checkMessages(payload).reduce(
              (total, message) => total + message.content.length,
              0,
            );
          const basePayload = buildPayload(true, []);
          if (checkCharacterCount(basePayload) > MAX_CHECK_PROMPT_CHARACTERS)
            throw new Error("Workers AI draft is too large to check");
          const firstPairs: {
            pair: number;
            itemIndex: number;
            sectionId: string;
          }[] = [];
          for (const [pair, citation] of citationPairs.entries()) {
            const candidate = [...firstPairs, { ...citation, pair }];
            if (
              checkCharacterCount(buildPayload(true, candidate)) <=
              MAX_CHECK_PROMPT_CHARACTERS
            )
              firstPairs.push({ ...citation, pair });
          }
          const firstCheck = await runReply({
            ...modelInput(
              this.model,
              checkMessages(buildPayload(true, firstPairs)),
              checkSchema,
              "medium",
            ),
          });
          if (
            !Array.isArray(firstCheck.reply.contradicting) ||
            !firstCheck.reply.contradicting.every((entry) =>
              Number.isInteger(entry),
            ) ||
            !validSupported(firstCheck.reply.supported)
          )
            throw new Error("invalid draft check");
          const contradicting = new Set(firstCheck.reply.contradicting);
          if (items.every((_, entry) => contradicting.has(entry)))
            throw new Error(
              "Workers AI drafted no item consistent with the request",
            );
          const supported = new Map<number, string>();
          const addSupported = (
            entries: { pair: number; quote: string }[],
            checkedPairs: { pair: number }[],
          ) => {
            for (const { pair, quote } of entries) {
              const citation = citationPairs[pair];
              const section = citation && knownSections.get(citation.sectionId);
              if (
                checkedPairs.some((checked) => checked.pair === pair) &&
                section &&
                isCitableQuote(section.section.body, quote)
              )
                supported.set(pair, quote);
            }
          };
          addSupported(firstCheck.reply.supported, firstPairs);
          const remainingPairs = citationPairs
            .map((citation, pair) => ({ ...citation, pair }))
            .filter(
              (citation) =>
                !firstPairs.some((first) => first.pair === citation.pair),
            );
          const secondPairs: {
            pair: number;
            itemIndex: number;
            sectionId: string;
          }[] = [];
          for (const citation of remainingPairs) {
            const candidate = [...secondPairs, citation];
            if (
              checkCharacterCount(buildPayload(false, candidate)) <=
              MAX_CHECK_PROMPT_CHARACTERS
            )
              secondPairs.push(citation);
          }
          if (secondPairs.length) {
            const secondCheck = await runReply({
              ...modelInput(
                this.model,
                checkMessages(buildPayload(false, secondPairs)),
                {
                  type: "object",
                  required: ["supported"],
                  properties: {
                    supported: supportedSchema,
                  },
                },
                "medium",
              ),
            });
            if (!validSupported(secondCheck.reply.supported))
              throw new Error("invalid draft check");
            addSupported(secondCheck.reply.supported, secondPairs);
          }
          items = items
            .map((item, itemIndex) => {
              const quotes = Object.fromEntries(
                citationPairs.flatMap((citation, pair) => {
                  const quote = supported.get(pair);
                  return citation.itemIndex === itemIndex && quote !== undefined
                    ? [[citation.sectionId, quote]]
                    : [];
                }),
              );
              return { ...item, sectionIds: Object.keys(quotes), quotes };
            })
            .filter((_, itemIndex) => !contradicting.has(itemIndex));
          return { kind: "submit", items };
        }
        throw new Error("invalid drafting action");
      },
    };
  }
}
