export const CITATION_CHECK_SYSTEM_PROMPT = [
  "You check drafted entries against a change request and cited document sections. Reply with exactly one JSON object and nothing else.",
  "First write requestedOutcome as the end state the request wants and the failure it wants stopped, reading it from the title, test names, completion conditions and quoted assertions; a test name states behaviour that must hold.",
  "Then write one verdict for every entry in entries. Compare each clause of the entry (actions, checks, expected results and negations) with requestedOutcome. Set contradicting to true when any one clause expects the reported failure, negates or removes a behaviour the request requires, swaps the required and faulty state, or proposes something the request forbids or excludes, even if the other clauses are right or it is one of several alternatives. Copy that clause into conflictingClause; otherwise use an empty string.",
  "Judge from the request only, never from the sections. Adding detail or paraphrasing is not contradicting. Do not use wording specific to any one request.",
  "supported lists objects with pair and quote for pairs whose cited section grounds the entry: a sentence of it states the current behaviour, file, workflow step, option or past change that the entry is about, including an entry that asks to change, verify or estimate it. Copy that sentence character for character as quote; an entry you cannot quote is not supported. Read each pair on its own. The same product or feature name alone is not support. Leave the pair out when in doubt.",
].join("\n");

export const supportedSchema = {
  type: "array",
  items: {
    type: "object",
    required: ["pair", "quote"],
    additionalProperties: false,
    properties: { pair: { type: "integer" }, quote: { type: "string" } },
  },
};

export function validSupported(
  value: unknown,
): value is { pair: number; quote: string }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        Number.isInteger(entry.pair) &&
        typeof entry.quote === "string",
    )
  );
}

export const checkSchema = {
  type: "object",
  required: ["requestedOutcome", "verdicts", "supported"],
  additionalProperties: false,
  properties: {
    requestedOutcome: { type: "string" },
    verdicts: {
      type: "array",
      items: {
        type: "object",
        required: ["entry", "conflictingClause", "contradicting"],
        additionalProperties: false,
        properties: {
          entry: { type: "integer" },
          conflictingClause: { type: "string" },
          contradicting: { type: "boolean" },
        },
      },
    },
    supported: supportedSchema,
  },
};

export function checkedDraft<T>(
  reply: Record<string, unknown>,
  items: T[],
  provider: string,
) {
  if (
    typeof reply.requestedOutcome !== "string" ||
    !reply.requestedOutcome.trim() ||
    !Array.isArray(reply.verdicts) ||
    !validSupported(reply.supported)
  )
    throw new Error("invalid draft check");
  const verdicts = reply.verdicts;
  if (
    verdicts.some(
      (verdict) =>
        typeof verdict !== "object" ||
        verdict === null ||
        Array.isArray(verdict) ||
        Object.keys(verdict).length !== 3 ||
        !Object.hasOwn(verdict, "entry") ||
        !Object.hasOwn(verdict, "conflictingClause") ||
        !Object.hasOwn(verdict, "contradicting") ||
        !Number.isInteger(verdict.entry) ||
        typeof verdict.conflictingClause !== "string" ||
        typeof verdict.contradicting !== "boolean",
    )
  )
    throw new Error("invalid draft check");
  const verdictEntries = verdicts.map((verdict) => verdict.entry);
  if (
    verdictEntries.length !== new Set(verdictEntries).size ||
    verdictEntries.some((entry) => entry < 0 || entry >= items.length) ||
    items.some((_, entry) => !verdictEntries.includes(entry))
  )
    throw new Error("invalid draft check");
  const contradicting = new Set(
    verdicts
      .filter((verdict) => verdict.contradicting)
      .map((verdict) => verdict.entry),
  );
  if (items.every((_, entry) => contradicting.has(entry)))
    throw new Error(`${provider} drafted no item consistent with the request`);
  return {
    supported: reply.supported,
    select: (checkedItems: T[]) =>
      checkedItems.filter((_, entry) => !contradicting.has(entry)),
  };
}

export function citationCheckPayload(
  request: string,
  items: { content: string; sectionIds: string[] }[],
  sectionBodies: Map<string, string>,
) {
  const pairs = items.flatMap((item, itemIndex) =>
    item.sectionIds.flatMap((sectionId) =>
      sectionBodies.has(sectionId) ? [{ itemIndex, sectionId }] : [],
    ),
  );
  const sectionIds = [...new Set(pairs.map((pair) => pair.sectionId))];
  const sectionNumbers = new Map(
    sectionIds.map((sectionId, section) => [sectionId, section]),
  );
  return {
    pairs,
    payload: {
      request,
      entries: items.map((item, entry) => ({ entry, content: item.content })),
      sections: sectionIds.map((sectionId, section) => ({
        section,
        text: sectionBodies.get(sectionId),
      })),
      citations: pairs.map((citation, pair) => ({
        pair,
        entry: citation.itemIndex,
        section: sectionNumbers.get(citation.sectionId),
      })),
    },
  };
}
