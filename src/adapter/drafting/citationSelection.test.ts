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

  it("answers every item across multiple selection chunks", async () => {
    const items = Array.from({ length: 4 }, (_, index) => ({
      ...item,
      content: `Change invoice field ${index}`,
    }));
    const sections = items.map((_, itemIndex) =>
      Array.from({ length: 3 }, (_, sectionIndex) => ({
        ...section,
        id: `section-${itemIndex}-${sectionIndex}`,
        body: "A large section body. ".repeat(120),
      })),
    );
    const sectionSearch = async (query: string) => {
      const itemIndex = Number(query.match(/topic\d+/)?.[0].slice(5));
      return sections[itemIndex] ?? [];
    };
    const calls: number[][] = [];
    const select = async (_system: string, user: string) => {
      const payload = JSON.parse(user) as {
        entries: { entry: number; candidates: string[] }[];
      };
      calls.push(payload.entries.map(({ entry }) => entry));
      return {
        selections: payload.entries.map(({ entry, candidates }) => ({
          entry,
          sectionId: candidates[0],
        })),
      };
    };

    const result = await selectDraftingCitations(
      items,
      items.map((_, index) => [`topic${index}`]),
      sectionSearch,
      select,
    );

    expect(calls.length).toBeGreaterThan(1);
    expect(result.items).toEqual(
      items.map((currentItem, index) => ({
        ...currentItem,
        sectionIds: [sections[index][0].id],
      })),
    );
  });
});
