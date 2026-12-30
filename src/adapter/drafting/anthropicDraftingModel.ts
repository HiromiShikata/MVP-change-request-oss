import Anthropic from "@anthropic-ai/sdk";
import type {
  ContentBlock,
  Message,
} from "@anthropic-ai/sdk/resources/messages/messages";
import type {
  DraftingModel,
  DraftingRequest,
  DraftingSearchResult,
  DraftingStep,
} from "../../domain/usecase/adapter-interface/draftingModel";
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
  startSession(request: DraftingRequest) {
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
                          sectionIds: {
                            type: "array",
                            items: { type: "string" },
                          },
                          effortDays: { type: ["number", "null"] },
                        },
                        required: [
                          "category",
                          "content",
                          "sectionIds",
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
          return {
            kind: "submit",
            items: input.items.map((item) =>
              proposal({ ...record(item), quotes: {} }),
            ),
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
