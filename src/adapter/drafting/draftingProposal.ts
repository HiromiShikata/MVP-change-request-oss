import type { DraftingItemProposal } from "../../domain/usecase/adapter-interface/draftingModel";

export const categories = new Set<string>([
  "requirement",
  "affected_scope",
  "test_viewpoint",
  "estimate",
]);
export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("invalid tool input");
  return value as Record<string, unknown>;
}
export function string(value: unknown): string {
  if (typeof value !== "string") throw new Error("invalid tool input");
  return value;
}
export function proposal(value: unknown): DraftingItemProposal {
  const item = record(value);
  const category = string(item.category);
  const quotes = record(item.quotes);
  if (
    !Object.values(quotes).every((quote) => typeof quote === "string") ||
    !categories.has(category) ||
    typeof item.content !== "string" ||
    !Array.isArray(item.sectionIds) ||
    !item.sectionIds.every((id) => typeof id === "string") ||
    (item.effortDays !== null && typeof item.effortDays !== "number")
  )
    throw new Error("invalid draft");
  return {
    category: category as DraftingItemProposal["category"],
    content: item.content,
    sectionIds: item.sectionIds,
    quotes: quotes as Record<string, string>,
    effortDays: item.effortDays as number | null,
  };
}
