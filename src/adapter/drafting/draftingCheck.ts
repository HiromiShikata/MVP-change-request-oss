export const CITATION_CHECK_SYSTEM_PROMPT = [
  "You check drafted entries against a change request and cited document sections. Reply with exactly one JSON object and nothing else.",
  "contradicting lists the entry numbers whose content says the opposite of the request, or proposes doing something the request forbids, excludes or reports as the failure to be stopped, even as one of several alternatives. Judge this from the request only, never from the sections. An entry that adds detail, paraphrases, or is not mentioned in the request is not contradicting.",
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
  required: ["contradicting", "supported"],
  additionalProperties: false,
  properties: {
    contradicting: { type: "array", items: { type: "integer" } },
    supported: supportedSchema,
  },
};

export function checkedDraft<T>(
  reply: Record<string, unknown>,
  items: T[],
  provider: string,
) {
  if (
    !Array.isArray(reply.contradicting) ||
    !reply.contradicting.every((entry) => Number.isInteger(entry)) ||
    !validSupported(reply.supported)
  )
    throw new Error("invalid draft check");
  const contradicting = new Set(reply.contradicting);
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
