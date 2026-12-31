import type {
  DraftingItemProposal,
  DraftingSection,
  DraftingSectionSearch,
} from "../../domain/usecase/adapter-interface/draftingModel";

type CitationSelectionItem = DraftingItemProposal & { keywords: string[] };
export const CITATION_SELECTION_SYSTEM_PROMPT = [
  "You select citations",
  "Reply with exactly one JSON object and nothing else.",
  'For every entry, select one candidate section id or explicitly select "none".',
  "Select a section only when its body directly supports the entry. Do not select a merely related section.",
].join("\n");

export const citationSelectionSchema = {
  type: "object",
  required: ["selections"],
  additionalProperties: false,
  properties: {
    selections: {
      type: "array",
      items: {
        type: "object",
        required: ["entry", "sectionId"],
        additionalProperties: false,
        properties: {
          entry: { type: "integer" },
          sectionId: { type: "string" },
        },
      },
    },
  },
};

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

function queryWords(item: CitationSelectionItem): string[] {
  const segmenter = new Intl.Segmenter("ja", { granularity: "word" });
  const contentWords = [...segmenter.segment(item.content)]
    .filter(
      (segment) =>
        segment.isWordLike &&
        segment.segment.length >= 2 &&
        !/^\p{Script=Hiragana}+$/u.test(segment.segment),
    )
    .map((segment) => segment.segment);
  const words = [...contentWords, ...item.keywords];
  return [...new Set(words)]
    .filter((word) => utf8Length(word) <= 48)
    .slice(0, 20);
}

function parseSelectionReply(value: unknown): Map<number, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("invalid citation selection");
  const selections = (value as Record<string, unknown>).selections;
  if (!Array.isArray(selections)) throw new Error("invalid citation selection");
  const parsed = new Map<number, string>();
  for (const selection of selections) {
    if (
      typeof selection !== "object" ||
      selection === null ||
      Array.isArray(selection) ||
      !Number.isInteger((selection as Record<string, unknown>).entry) ||
      typeof (selection as Record<string, unknown>).sectionId !== "string"
    )
      continue;
    const entry = (selection as Record<string, unknown>).entry as number;
    if (!parsed.has(entry))
      parsed.set(
        entry,
        (selection as Record<string, unknown>).sectionId as string,
      );
  }
  return parsed;
}

export async function selectDraftingCitations(
  items: DraftingItemProposal[],
  keywords: string[][],
  sectionSearch: DraftingSectionSearch,
  select: (system: string, user: string) => Promise<unknown>,
): Promise<{ items: DraftingItemProposal[]; sections: DraftingSection[] }> {
  const candidates = new Map<number, string[]>();
  const sections = new Map<string, DraftingSection>();
  const searchableItems = items.map((item, index) => ({
    ...item,
    keywords: keywords[index] ?? [],
  }));
  for (const [entry, item] of searchableItems.entries()) {
    const words = queryWords(item);
    if (!words.length) continue;
    const found = await sectionSearch(words.join(" "));
    const ids: string[] = [];
    for (const section of found.slice(0, 3)) {
      if (!sections.has(section.id)) sections.set(section.id, section);
      if (!ids.includes(section.id)) ids.push(section.id);
    }
    if (ids.length) candidates.set(entry, ids);
  }
  if (!candidates.size) return { items, sections: [...sections.values()] };

  const unanswered = new Set(candidates.keys());
  const selected = new Map<number, string>();
  for (let attempt = 0; attempt < 2 && unanswered.size; attempt += 1) {
    const pending = [...unanswered];
    for (let start = 0; start < pending.length; ) {
      const chunk: number[] = [];
      for (const entry of pending.slice(start)) {
        const candidateSections = [
          ...new Set(chunk.flatMap((index) => candidates.get(index) ?? [])),
          ...(candidates.get(entry) ?? []),
        ];
        const payload = {
          entries: [...chunk, entry].map((index) => ({
            entry: index,
            content: items[index]?.content ?? "",
            candidates: candidates.get(index) ?? [],
          })),
          sections: [...new Set(candidateSections)].map((id) => {
            const section = sections.get(id);
            return {
              id,
              documentTitle: section?.documentTitle ?? "",
              location: section?.location ?? "",
              body: section?.body ?? "",
            };
          }),
        };
        if (JSON.stringify(payload).length > 18000 && chunk.length) break;
        chunk.push(entry);
      }
      if (!chunk.length) throw new Error("incomplete citation selection");
      const payload = {
        entries: chunk.map((entry) => ({
          entry,
          content: items[entry]?.content ?? "",
          candidates: candidates.get(entry) ?? [],
        })),
        sections: [
          ...new Set(chunk.flatMap((entry) => candidates.get(entry) ?? [])),
        ].map((id) => {
          const section = sections.get(id);
          return {
            id,
            documentTitle: section?.documentTitle ?? "",
            location: section?.location ?? "",
            body: section?.body ?? "",
          };
        }),
      };
      const reply = parseSelectionReply(
        await select(CITATION_SELECTION_SYSTEM_PROMPT, JSON.stringify(payload)),
      );
      for (const entry of chunk) {
        const sectionId = reply.get(entry);
        if (sectionId === "none") {
          unanswered.delete(entry);
          selected.set(entry, sectionId);
        } else if (sectionId && candidates.get(entry)?.includes(sectionId)) {
          unanswered.delete(entry);
          selected.set(entry, sectionId);
        }
      }
      start += chunk.length;
    }
  }
  if (unanswered.size) throw new Error("incomplete citation selection");
  return {
    items: items.map((item, entry) => {
      const sectionId = selected.get(entry);
      return sectionId &&
        sectionId !== "none" &&
        !item.sectionIds.includes(sectionId)
        ? { ...item, sectionIds: [...item.sectionIds, sectionId] }
        : item;
    }),
    sections: [...sections.values()],
  };
}
