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
import { categories, proposal, record, string } from "./draftingProposal";
import { statesEffort, withoutEffortStatement } from "./effortStatement";

const DRAFTING_SYSTEM_PROMPT =
  "対象のシステムで確かめていない状態（過去の改修が反映済みか、今の版、今のコードの構成）は断定せず「確かめる」と書く。工数の日数は、引用した文が実際の工数を述べるときだけ書き、ほかは日数も effortDays も書かない。引用は、項目が求める結果か、項目が変える今の動きを述べる文だけにする。確認の観点は、操作と、確かめる値と、期待する結果を 1 つずつ書く。";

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
  startSession(
    request: DraftingRequest,
    _sectionSearch: DraftingSectionSearch,
  ) {
    const sectionBodies = new Map<string, string>();
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content: `依頼タイトル: ${request.title}\n本文: ${request.body}\nシステム: ${request.systemLabel ?? "未指定"}`,
      },
    ];
    let retryUsed = false;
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
        while (true) {
          let response: Message;
          try {
            response = (await this.client.beta.messages.create(
              {
                model: request.model,
                max_tokens: 16000,
                thinking: { type: "adaptive" },
                output_config: { effort: "medium" },
                system: DRAFTING_SYSTEM_PROMPT,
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
                              category: {
                                type: "string",
                                enum: [...categories],
                              },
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
                              effortDays: { type: ["number", "null"] },
                            },
                            required: [
                              "category",
                              "content",
                              "citations",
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
            )) as Message;
          } catch (error) {
            if (retryUsed && error instanceof TypeError)
              throw new Error("model stopped");
            throw error;
          }
          const message = response;
          if (message.stop_reason !== "tool_use") {
            messages.push({ role: "assistant", content: message.content });
            if (message.stop_reason === "end_turn" && !retryUsed) {
              retryUsed = true;
              messages.push({
                role: "user",
                content:
                  "文章で終えず、ツールを呼び出して下書きを提出してください。",
              });
              continue;
            }
            throw new Error("model stopped");
          }
          messages.push({ role: "assistant", content: message.content });
          const tools = message.content.filter(toolBlock);
          if (!tools.length) throw new Error("missing tool");
          const submit = tools.find((tool) => tool.name === "submit_draft");
          if (submit) {
            try {
              const input = record(submit.input);
              if (!Array.isArray(input.items))
                throw new Error("items is not an array");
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
                const effortQuote = Object.values(quotes).some(statesEffort);
                const content = string(entry.content);
                const itemContent =
                  entry.category === "estimate" && !effortQuote
                    ? withoutEffortStatement(content)
                    : content;
                if (entry.category === "estimate" && !itemContent) return null;
                return proposal({
                  ...entry,
                  content: itemContent,
                  sectionIds: Object.keys(quotes),
                  quotes,
                  effortDays: effortQuote ? entry.effortDays : null,
                });
              });
              return {
                kind: "submit",
                items: parsedItems.filter(
                  (item): item is NonNullable<typeof item> => item !== null,
                ),
              };
            } catch (error) {
              if (retryUsed) throw error;
              retryUsed = true;
              const reason =
                error instanceof Error ? error.message : "invalid input";
              messages.push({
                role: "user",
                content: tools.map((tool) => ({
                  type: "tool_result" as const,
                  tool_use_id: tool.id,
                  is_error: true,
                  content: `submit_draft input is invalid: ${reason}`,
                })),
              });
              continue;
            }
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
        }
      },
    };
  }
}
