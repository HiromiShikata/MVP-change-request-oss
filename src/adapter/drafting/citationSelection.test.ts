import { describe, expect, it } from "vitest";
import type {
  DraftingItemProposal,
  DraftingSection,
} from "../../domain/usecase/adapter-interface/draftingModel";
import { selectDraftingCitations } from "./citationSelection";

const item: DraftingItemProposal = {
  category: "requirement",
  content: "Change the invoice address",
  sectionIds: [],
  quotes: {},
  effortDays: null,
};

const section: DraftingSection = {
  id: "section-a",
  documentTitle: "Specification",
  documentKind: "specification",
  location: "1",
  body: "The invoice address is displayed on the invoice.",
};

const malformedReplies: { name: string; reply: unknown }[] = [
  { name: "a null reply", reply: null },
  { name: "an array reply", reply: [] },
  { name: "a string reply", reply: "not an object" },
  { name: "an object without selections", reply: {} },
  { name: "an object with non-array selections", reply: { selections: null } },
];

describe("selectDraftingCitations", () => {
  it.each(malformedReplies)("rejects $name", async ({ reply }) => {
    const sectionSearch = async () => [section];
    const select = async () => reply;

    await expect(
      selectDraftingCitations([item], [[]], sectionSearch, select),
    ).rejects.toThrow("invalid citation selection");
  });

  it("skips malformed entries and uses valid entries", async () => {
    const sectionSearch = async () => [section];
    const select = async () => ({
      selections: [
        null,
        [],
        { entry: "0", sectionId: section.id },
        { entry: 0 },
        { entry: 0, sectionId: 42 },
        { entry: 0, sectionId: section.id },
      ],
    });

    await expect(
      selectDraftingCitations([item], [[]], sectionSearch, select),
    ).resolves.toEqual({
      items: [{ ...item, sectionIds: [section.id] }],
      sections: [section],
    });
  });
});
