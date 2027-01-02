export type DocumentKind = "specification" | "change_record" | "public_notice";
export type ChangeRequestItemCategory =
  "requirement" | "affected_scope" | "test_viewpoint" | "estimate";
export type DraftingRequest = {
  model: string;
  title: string;
  body: string;
  systemLabel: string | null;
};
export type DraftingSection = {
  id: string;
  documentTitle: string;
  documentKind: DocumentKind;
  location: string;
  body: string;
};
export type DraftingSectionSearch = (
  text: string,
) => Promise<DraftingSection[]>;
export type DraftingSearchResult = {
  callId: string;
  sections: DraftingSection[];
};
export type DraftingItemProposal = {
  category: ChangeRequestItemCategory;
  content: string;
  sectionIds: string[];
  quotes: Record<string, string>;
  effortDays: number | null;
};
export type DraftingStep =
  | { kind: "search"; searches: { callId: string; query: string }[] }
  | { kind: "submit"; items: DraftingItemProposal[] };
export interface DraftingSession {
  nextStep(results: DraftingSearchResult[]): Promise<DraftingStep>;
}
export interface DraftingModel {
  /** True when startSession uses DraftingRequest.model; false when it ignores it. */
  readonly honorsRequestModel?: boolean;
  startSession(
    request: DraftingRequest,
    sectionSearch: DraftingSectionSearch,
  ): DraftingSession;
}
