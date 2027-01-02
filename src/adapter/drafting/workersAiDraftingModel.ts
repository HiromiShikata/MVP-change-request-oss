import { isCitableQuote } from "../../domain/entity/sectionText";
import type {
  DraftingModel,
  DraftingRequest,
  DraftingSearchResult,
  DraftingSectionSearch,
  DraftingSession,
  DraftingStep,
} from "../../domain/usecase/adapter-interface/draftingModel";
import {
  citationSelectionSchema,
  selectDraftingCitations,
} from "./citationSelection";
import {
  CONFLICT_CHECK_SYSTEM_PROMPT,
  checkedConflicts,
  checkedMethods,
  conflictCheckSchema,
  GROUNDING_CHECK_SYSTEM_PROMPT,
  groundingSchema,
  METHOD_CHECK_SYSTEM_PROMPT,
  methodCheckSchema,
  methodDropReason,
  supportedSchema,
  validSupported,
} from "./draftingCheck";
import { proposal, record, string } from "./draftingProposal";

export type WorkersAiBinding = {
  run(model: string, input: unknown): Promise<unknown>;
};

export const WORKERS_AI_DRAFTING_MODEL = "@cf/openai/gpt-oss-120b";
const GPT_OSS_MODEL = "@cf/openai/gpt-oss-120b";
const MAX_OUTPUT_TOKENS = 4000;
const MAX_MODEL_CALLS_PER_DRAFT = 11;
const MAX_INITIAL_REQUEST_CHARACTERS = 6000;
const MAX_CHECK_PROMPT_CHARACTERS = 18000;
const MAX_CONTEXT_CHARACTERS = 16000;
const MAX_ASSISTANT_HISTORY_CHARACTERS = 1000;
const MAX_SECTION_BODY_CHARACTERS = 2000;

const systemPrompt = [
  "You draft change-request items for a Japanese software maintenance team.",
  "Reply with exactly one JSON object and nothing else.",
  'To search the document sections, reply {"action":"search","queries":["keyword", ...]} with at most 8 short keywords.',
  'To submit the draft, reply {"action":"submit","requirement":[entry, ...],"affected_scope":[entry, ...],"test_viewpoint":[entry, ...],"estimate":[entry, ...]} where an entry is {"content":"Japanese text","sectionIds":["section id from the search results"],"keywords":["search word", ...],"effortDays":number or null}.',
  "keywords contains 2 to 5 search words in the language of the reference document sections found, naming the subject of the entry.",
  "Submit at least one item for each of the four categories.",
  "requirement holds one requirement entry for every goal, completion condition and scope limit stated in the request, never merging two of them into one entry.",
  "affected_scope holds one entry for every file, workflow or behaviour the change touches. test_viewpoint holds one entry for every test viewpoint (behaviour to verify). estimate holds one estimate entry for every piece of work.",
  "Cite a section id only when the text of that section describes the subject of the entry. Use an empty sectionIds array when no section does.",
  "The request states what to change; document sections only describe the existing system and past changes. Never draft an entry that does what the request forbids or reports as the failure, even when a section describes it.",
  "Write each entry as the end state the request requires and the result its check should show. Do not decide how to make the change. A test viewpoint states its expected result in the same direction as the request sentence.",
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
    required: ["content", "sectionIds", "keywords", "effortDays"],
    properties: {
      content: { type: "string" },
      sectionIds: { type: "array", items: { type: "string" } },
      keywords: { type: "array", items: { type: "string" }, maxItems: 5 },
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

export type DraftingDrop = {
  category: string;
  content: string;
  reason: string;
};

export type DraftingTrace = (drop: DraftingDrop) => void;

export class WorkersAiDraftingModel implements DraftingModel {
  constructor(
    private readonly ai: WorkersAiBinding,
    private readonly model: string = WORKERS_AI_DRAFTING_MODEL,
    private readonly trace: DraftingTrace = () => undefined,
  ) {}

  startSession(
    request: DraftingRequest,
    sectionSearch: DraftingSectionSearch,
  ): DraftingSession {
    const requestPrefix = `依頼タイトル: ${request.title}\n本文: `;
    const requestSuffix = `\nシステム: ${request.systemLabel ?? "未指定"}`;
    const completeRequest = `${requestPrefix}${request.body}${requestSuffix}`;
    const initialRequest = truncate(
      completeRequest,
      MAX_INITIAL_REQUEST_CHARACTERS,
    );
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
          if (Array.isArray(reply.items)) {
            return reply.items.map((entry) => {
              const entryRecord = record(entry);
              return {
                item: proposal({ ...entryRecord, quotes: {} }),
                keywords: Array.isArray(entryRecord.keywords)
                  ? entryRecord.keywords
                      .filter(
                        (keyword): keyword is string =>
                          typeof keyword === "string",
                      )
                      .slice(0, 5)
                  : [],
              };
            });
          }
          const categoryEntries = [
            ["requirement", reply.requirement],
            ["affected_scope", reply.affected_scope],
            ["test_viewpoint", reply.test_viewpoint],
            ["estimate", reply.estimate],
          ] as const;
          if (categoryEntries.every(([, entries]) => entries === undefined))
            throw new Error("invalid submit");
          return categoryEntries.flatMap(([category, entries]) => {
            if (entries === undefined) return [];
            if (!Array.isArray(entries)) throw new Error("invalid submit");
            return entries.map((entry) => {
              const entryRecord = record(entry);
              return {
                item: proposal({
                  ...entryRecord,
                  category,
                  quotes: {},
                }),
                keywords: Array.isArray(entryRecord.keywords)
                  ? entryRecord.keywords
                      .filter(
                        (keyword): keyword is string =>
                          typeof keyword === "string",
                      )
                      .slice(0, 5)
                  : [],
              };
            });
          });
        };
        const { text, reply } = await runReply(input);
        const parsedItems =
          reply.action === "submit" ? itemsForSubmit(reply) : [];
        let items = parsedItems.map(({ item }) => item);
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
            { role: "system" as const, content: GROUNDING_CHECK_SYSTEM_PROMPT },
            { role: "user" as const, content: JSON.stringify(payload) },
          ];
          const checkCharacterCount = (payload: unknown) =>
            checkMessages(payload).reduce(
              (total, message) => total + message.content.length,
              0,
            );
          const keywords = parsedItems.map(({ keywords }) => keywords);
          const selected = await selectDraftingCitations(
            items,
            keywords,
            sectionSearch,
            async (system, user) => {
              const result = await runReply({
                ...modelInput(
                  this.model,
                  [
                    { role: "system", content: system },
                    { role: "user", content: user },
                  ],
                  citationSelectionSchema,
                  "low",
                ),
              });
              return result.reply;
            },
          );
          for (const section of selected.sections) {
            if (!knownSections.has(section.id))
              knownSections.set(section.id, { callId: "citation", section });
          }
          items = selected.items;
          const citationPairs = items.flatMap((item, itemIndex) =>
            item.sectionIds.flatMap((sectionId) =>
              knownSections.has(sectionId) ? [{ itemIndex, sectionId }] : [],
            ),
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
          const methodMessages = [
            { role: "system" as const, content: METHOD_CHECK_SYSTEM_PROMPT },
            {
              role: "user" as const,
              content: JSON.stringify({
                request: initialRequest,
                entries: items.map((item, entry) => ({
                  entry,
                  category: item.category,
                  content: item.content,
                })),
                sections: [...knownSections.values()]
                  .map(({ section }) => section)
                  .reduce(
                    (selected, section) => {
                      if (selected.total + section.body.length > 6000)
                        return selected;
                      selected.sections.push({
                        section: selected.sections.length,
                        text: section.body,
                      });
                      selected.total += section.body.length;
                      return selected;
                    },
                    { sections: [] as { section: number; text: string }[], total: 0 },
                  ).sections,
              }),
            },
          ];
          if (
            methodMessages.reduce(
              (total, message) => total + message.content.length,
              0,
            ) > MAX_CHECK_PROMPT_CHARACTERS
          )
            throw new Error("Workers AI draft is too large to check");
          const checkedReply = async (
            messages: { role: "system" | "user"; content: string }[],
            schema: Record<string, unknown>,
            validate: (reply: Record<string, unknown>) => unknown,
          ) => {
            for (let attempt = 0; attempt < 2; attempt += 1) {
              try {
                const result = await runReply({
                  ...modelInput(this.model, messages, schema, "medium"),
                  max_tokens: 8000,
                });
                return validate(result.reply);
              } catch (error) {
                if (attempt === 1) {
                  if (
                    error instanceof Error &&
                    error.message.includes("stopped for length")
                  )
                    throw error;
                  throw new Error("invalid draft check");
                }
              }
            }
            throw new Error("invalid draft check");
          };
          const methodCheck = (await checkedReply(
            methodMessages,
            methodCheckSchema,
            (reply) => checkedMethods(reply, items.length, initialRequest),
          )) as ReturnType<typeof checkedMethods>;
          const conflictMessages = [
            { role: "system" as const, content: CONFLICT_CHECK_SYSTEM_PROMPT },
            {
              role: "user" as const,
              content: JSON.stringify({
                sentence: methodCheck.sentence,
                entries: items.map((item, entry) => ({
                  entry,
                  content: item.content,
                })),
              }),
            },
          ];
          if (
            conflictMessages.reduce(
              (total, message) => total + message.content.length,
              0,
            ) > MAX_CHECK_PROMPT_CHARACTERS
          )
            throw new Error("Workers AI draft is too large to check");
          const conflicting = (await checkedReply(
            conflictMessages,
            conflictCheckSchema,
            (reply) => checkedConflicts(reply, items.length),
          )) as Set<number>;
          const keep = items.map((item, entry) => {
            const citedBodies = item.sectionIds.flatMap((sectionId) => {
              const body = knownSections.get(sectionId)?.section.body;
              return body === undefined ? [] : [body];
            });
            const methodInfo = methodCheck.entries[entry];
            const methodSection =
              methodInfo?.section !== undefined && methodInfo.section >= 0
                ? [...knownSections.values()][methodInfo.section]?.section
                : undefined;
            const methodReason = methodDropReason(
              item.category,
              methodCheck.addedMethods[entry] ?? "",
              citedBodies,
              methodSection?.body,
              methodInfo?.quote,
            );
            const unwrittenTarget =
              item.category === "affected_scope" &&
              (methodInfo?.unwrittenTargets ?? []).some(
                (target) =>
                  target !== "" &&
                  item.content.includes(target) &&
                  !initialRequest.includes(target) &&
                  ![...knownSections.values()].some(({ section }) =>
                    section.body.includes(target),
                  ),
              );
            const reason =
              methodReason ??
              (unwrittenTarget
                ? "names a screen, report or data that is not written in the request or documents"
                : undefined) ??
              (conflicting.has(entry)
                ? "conflicts with the state the request requires"
                : undefined);
            if (reason !== undefined)
              this.trace({
                category: item.category,
                content: item.content,
                reason,
              });
            return reason === undefined;
          });
          const firstSupported = (await checkedReply(
            checkMessages(buildPayload(true, firstPairs)),
            groundingSchema,
            (reply) => {
              if (!validSupported(reply.supported))
                throw new Error("invalid draft check");
              return reply.supported;
            },
          )) as { pair: number; claim?: string; quote: string }[];
          const supported = new Map<number, string>();
          const addSupported = (
            entries: { pair: number; claim?: string; quote: string }[],
            checkedPairs: { pair: number }[],
          ) => {
            for (const { pair, claim, quote } of entries) {
              const citation = citationPairs[pair];
              const section = citation && knownSections.get(citation.sectionId);
              if (
                checkedPairs.some((checked) => checked.pair === pair) &&
                section &&
                (claim === undefined ||
                  (claim.trim() !== "" &&
                    items[citation.itemIndex]?.content.includes(claim))) &&
                isCitableQuote(section.section.body, quote)
              )
                supported.set(pair, quote);
            }
          };
          addSupported(firstSupported, firstPairs);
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
            const secondSupported = (await checkedReply(
              checkMessages(buildPayload(false, secondPairs)),
              {
                type: "object",
                required: ["supported"],
                properties: { supported: supportedSchema },
              },
              (reply) => {
                if (!validSupported(reply.supported))
                  throw new Error("invalid draft check");
                return reply.supported;
              },
            )) as { pair: number; claim?: string; quote: string }[];
            addSupported(secondSupported, secondPairs);
          }
          items = items
            .map((item, itemIndex) => {
              const methodInfo = methodCheck.entries[itemIndex];
              const methodSection =
                methodInfo?.section !== undefined && methodInfo.section >= 0
                  ? [...knownSections.values()][methodInfo.section]?.section
                  : undefined;
              const methodCitation =
                methodSection &&
                methodInfo?.quote &&
                isCitableQuote(methodSection.body, methodInfo.quote) &&
                methodCheck.addedMethods[itemIndex]?.trim()
                  ? [[methodSection.id, methodInfo.quote] as [string, string]]
                  : [];
              const quotes = Object.fromEntries([
                ...methodCitation,
                ...citationPairs.flatMap((citation, pair) => {
                  const quote = supported.get(pair);
                  return citation.itemIndex === itemIndex && quote !== undefined
                    ? [[citation.sectionId, quote] as [string, string]]
                    : [];
                }),
              ]);
              const sectionIds = Object.keys(quotes);
              return {
                ...item,
                sectionIds,
                quotes,
              };
            })
            .filter((_, entry) => keep[entry]);
          return { kind: "submit", items };
        }
        throw new Error("invalid drafting action");
      },
    };
  }
}
