import type {
  DraftingModel,
  DraftingRequest,
  DraftingSectionSearch,
} from "../../domain/usecase/adapter-interface/draftingModel";

export class UnconfiguredDraftingModel implements DraftingModel {
  startSession(
    _request: DraftingRequest,
    _sectionSearch: DraftingSectionSearch,
  ) {
    return {
      nextStep: async () => {
        throw new Error("ANTHROPIC_API_KEY is not configured");
      },
    };
  }
}
