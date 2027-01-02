import Anthropic from "@anthropic-ai/sdk";
import type {
  ContentBlock,
  Message,
} from "@anthropic-ai/sdk/resources/messages/messages";
import { isCitableQuote } from "../../domain/entity/sectionText";
import type {
  DraftingModel,
  DraftingRequest,
  DraftingSearchResult,
  DraftingSectionSearch,
  DraftingStep,
} from "../../domain/usecase/adapter-interface/draftingModel";
import {
  citationSelectionSchema,
  selectDraftingCitations,
} from "./citationSelection";
import {
  CITATION_CHECK_SYSTEM_PROMPT,
  checkedDraft,
  checkSchema,
  citationCheckPayload,
  isWrittenName,
  MalformedDraftReplyError,
} from "./draftingCheck";
import { categories, proposal, record, string } from "./draftingProposal";

function toolBlock(
  block: ContentBlock,
): block is Extract<ContentBlock, { type: "tool_use" }> {
  return block.type === "tool_use";
}
export class AnthropicDraftingModel implements DraftingModel {
  private readonly client: Anthropic;
  constructor(apiKey: string, fetch?: typeof globalThis.fetch) {
    this.client = new Anthropic({
      apiKey,
      ...(fetch
        ? {
            fetch: async (input, init) => {
              const headers = new Headers(init?.headers);
              headers.set("x-api-key", apiKey);
              headers.set("anthropic-version", "2023-06-01");
              return fetch(input, { ...init, headers });
            },
          }
        : {}),
    });
  }
  startSession(request: DraftingRequest, sectionSearch: DraftingSectionSearch) {
    const sectionBodies = new Map<string, string>();
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content: `依頼タイトル: ${request.title}\n本文: ${request.body}\nシステム: ${request.systemLabel ?? "未指定"}`,
      },
    ];
    return {
      nextStep: async (
        results: DraftingSearchResult[],
      ): Promise<DraftingStep> => {
        if (results.length) {
          if (messages.at(-1)?.role !== "assistant")
            throw new Error("invalid session");
          for (const result of results)
            for (const section of result.sections)
              sectionBodies.set(section.id, section.body);
          messages.push({
            role: "user",
            content: results.map((result) => ({
              type: "tool_result" as const,
              tool_use_id: result.callId,
              content: JSON.stringify(result.sections),
            })),
          });
        }
        const response = await this.client.beta.messages.create(
          {
            model: request.model,
            max_tokens: 16000,
            thinking: { type: "adaptive" },
            output_config: { effort: "medium" },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            tool_choice: { type: "auto" },
            tools: [
              {
                name: "search_document_sections",
                description: "全文検索",
                strict: true,
                input_schema: {
                  type: "object",
                  properties: { query: { type: "string" } },
                  required: ["query"],
                  additionalProperties: false,
                },
              },
              {
                name: "submit_draft",
                description: "下書きを提出",
                strict: true,
                input_schema: {
                  type: "object",
                  properties: {
                    items: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          category: { type: "string", enum: [...categories] },
                          content: { type: "string" },
                          citations: {
                            type: "array",
                            items: {
                              type: "object",
                              properties: {
                                sectionId: { type: "string" },
                                quote: {
                                  type: "string",
                                  description:
                                    "Verbatim quote from the cited section",
                                },
                              },
                              required: ["sectionId", "quote"],
                              additionalProperties: false,
                            },
                          },
                          keywords: {
                            type: "array",
                            items: { type: "string" },
                            minItems: 2,
                            maxItems: 5,
                            description:
                              "2 to 5 search words in the language of the reference document sections found, naming the subject of this entry",
                          },
                          effortDays: { type: ["number", "null"] },
                        },
                        required: [
                          "category",
                          "content",
                          "citations",
                          "keywords",
                          "effortDays",
                        ],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["items"],
                  additionalProperties: false,
                },
              },
            ],
            messages,
          },
          { maxRetries: 1 },
        );
        const message = response as Message;
        if (message.stop_reason !== "tool_use")
          throw new Error("model stopped");
        messages.push({ role: "assistant", content: message.content });
        const tools = message.content.filter(toolBlock);
        if (!tools.length) throw new Error("missing tool");
        const submit = tools.find((tool) => tool.name === "submit_draft");
        if (submit) {
          const input = record(submit.input);
          if (!Array.isArray(input.items)) throw new Error("invalid draft");
          const parsedItems = input.items.map((item) => {
            const entry = record(item);
            if (!Array.isArray(entry.citations))
              throw new Error("invalid draft");
            const quotes = Object.fromEntries(
              entry.citations.flatMap((citation) => {
                const cited = record(citation);
                const sectionId = string(cited.sectionId);
                const quote = string(cited.quote);
                const body = sectionBodies.get(sectionId);
                return body !== undefined && isCitableQuote(body, quote)
                  ? [[sectionId, quote]]
                  : [];
              }),
            );
            return {
              item: proposal({
                ...entry,
                sectionIds: Object.keys(quotes),
                quotes,
              }),
              keywords: Array.isArray(entry.keywords)
                ? entry.keywords
                    .filter(
                      (keyword): keyword is string =>
                        typeof keyword === "string",
                    )
                    .slice(0, 5)
                : [],
            };
          });
          const items = parsedItems.map(({ item }) => item);
          if (!items.length) return { kind: "submit", items };
          const keywords = parsedItems.map(({ keywords }) => keywords);
          const selected = await selectDraftingCitations(
            items,
            keywords,
            sectionSearch,
            async (system, user) => {
              const selectionResponse = (await this.client.messages.create({
                model: request.model,
                max_tokens: 4000,
                system,
                output_config: {
                  format: {
                    type: "json_schema",
                    schema: citationSelectionSchema,
                  },
                },
                messages: [{ role: "user", content: user }],
              })) as Message;
              const selectionText = selectionResponse.content
                .filter((block) => block.type === "text")
                .map((block) => block.text)
                .join("");
              try {
                const start = selectionText.indexOf("{");
                const end = selectionText.lastIndexOf("}");
                if (start < 0 || end <= start) throw new Error("invalid");
                return JSON.parse(selectionText.slice(start, end + 1));
              } catch {
                throw new Error("invalid citation selection");
              }
            },
          );
          for (const section of selected.sections)
            sectionBodies.set(section.id, section.body);
          const { pairs, payload } = citationCheckPayload(
            `依頼タイトル: ${request.title}\n本文: ${request.body}\nシステム: ${request.systemLabel ?? "未指定"}`,
            selected.items,
            sectionBodies,
          );
          let check:
            | ReturnType<typeof checkedDraft<(typeof selected.items)[number]>>
            | undefined;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const checkResponse = await this.client.messages.create({
              model: request.model,
              max_tokens: 8000,
              system: CITATION_CHECK_SYSTEM_PROMPT,
              output_config: {
                format: { type: "json_schema", schema: checkSchema },
              },
              messages: [{ role: "user", content: JSON.stringify(payload) }],
            });
            try {
              const checkText = checkResponse.content
                .filter((block) => block.type === "text")
                .map((block) => block.text)
                .join("");
              const start = checkText.indexOf("{");
              const end = checkText.lastIndexOf("}");
              if (start < 0 || end <= start)
                throw new MalformedDraftReplyError("invalid draft check");
              let parsed: Record<string, unknown>;
              try {
                parsed = record(JSON.parse(checkText.slice(start, end + 1)));
              } catch (error) {
                throw new MalformedDraftReplyError(
                  error instanceof Error
                    ? error.message
                    : "invalid draft check",
                );
              }
              check = checkedDraft(parsed, selected.items, "Anthropic");
              break;
            } catch (error) {
              if (!(error instanceof MalformedDraftReplyError)) throw error;
              if (attempt === 1) throw new Error("invalid draft check");
            }
          }
          if (!check) throw new Error("invalid draft check");
          const supported = new Map<number, string>();
          for (const { pair, claim, quote } of check.supported) {
            const citation = pairs[pair];
            const body = citation && sectionBodies.get(citation.sectionId);
            if (
              citation !== undefined &&
              body !== undefined &&
              claim !== undefined &&
              claim.trim() !== "" &&
              selected.items[citation.itemIndex]?.content.includes(claim) &&
              isCitableQuote(body, quote)
            )
              supported.set(pair, quote);
          }
          const requestText = `依頼タイトル: ${request.title}\n本文: ${request.body}\nシステム: ${request.systemLabel ?? "未指定"}`;
          const unwritten = new Set<number>();
          for (const verdict of check.verdicts) {
            if (
              selected.items[verdict.entry]?.category === "affected_scope" &&
              Array.isArray(verdict.unwrittenTargets) &&
              verdict.unwrittenTargets.some(
                (target) =>
                  target !== "" &&
                  selected.items[verdict.entry]?.content.includes(target) &&
                  !isWrittenName(target, [
                    requestText,
                    ...sectionBodies.values(),
                  ]),
              )
            )
              unwritten.add(verdict.entry);
          }
          return {
            kind: "submit",
            items: check
              .select(
                selected.items.map((item, itemIndex) => {
                  const quotes = Object.fromEntries(
                    pairs.flatMap((citation, pair) => {
                      const quote = supported.get(pair);
                      return citation.itemIndex === itemIndex &&
                        quote !== undefined
                        ? [[citation.sectionId, quote]]
                        : [];
                    }),
                  );
                  return { ...item, sectionIds: Object.keys(quotes), quotes };
                }),
              )
              .filter((_, entry) => !unwritten.has(entry)),
          };
        }
        return {
          kind: "search",
          searches: tools.map((tool) => {
            if (tool.name !== "search_document_sections")
              throw new Error("unknown tool");
            const input = record(tool.input);
            return { callId: tool.id, query: string(input.query) };
          }),
        };
      },
    };
  }
}
