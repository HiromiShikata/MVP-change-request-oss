const SUPPORTED_RULE =
  "supported lists objects with pair and quote for pairs whose cited section grounds the entry: a sentence of it states the current behaviour, file, workflow step, option or past change that the entry is about, including an entry that asks to change, verify or estimate it. Copy that sentence character for character as quote; an entry you cannot quote is not supported. Read each pair on its own. The same product or feature name alone is not support. Leave the pair out when in doubt.";

export const CITATION_CHECK_SYSTEM_PROMPT = [
  "You check drafted entries against a change request and cited document sections. Reply with exactly one JSON object and nothing else.",
  "First write requestedOutcome as the end state the request wants and the failure it wants stopped, reading it from the title, test names, completion conditions and quoted assertions; a test name states behaviour that must hold.",
  "Then write one verdict for every entry in entries. Compare each clause of the entry (actions, checks, expected results and negations) with requestedOutcome. Set contradicting to true when any one clause expects the reported failure, negates or removes a behaviour the request requires, swaps the required and faulty state, or proposes something the request forbids or excludes, even if the other clauses are right or it is one of several alternatives. Copy that clause into conflictingClause; otherwise use an empty string.",
  "Judge from the request only, never from the sections. Adding detail or paraphrasing is not contradicting.",
  SUPPORTED_RULE,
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

export const GROUNDING_CHECK_SYSTEM_PROMPT = [
  'You check drafted entries against cited document sections. Reply with exactly one JSON object {"supported":[{"pair":integer,"quote":string}]} and nothing else.',
  SUPPORTED_RULE,
].join("\n");

export const METHOD_CHECK_SYSTEM_PROMPT = [
  'You check one change request and the drafted entries made for it. Reply with exactly one JSON object {"required":[{"sentence":string,"state":string}],"entries":[{"entry":integer,"addedMethod":string}]} and nothing else, with one object per entry.',
  "required: list the one to four sentences of the request that say what must hold when the work is done: the goal, and every quoted test name, which states behaviour that must hold. Copy each sentence character for character from the request. state says in a few words what it requires of the product. When the sentence names a test, state is the behaviour the test name describes, never that the test passes or its failure is fixed.",
  'addedMethod: for entries of category requirement or affected_scope, the words of the entry that name a way of making the change (a command, merge style, design or setting to switch to) that the request does not name as the way to do it, even when it is one of several alternatives or looks reasonable. Otherwise "". Investigating, fixing the cause, adding tests, verifying the end state and naming a file, step or component are not methods. Generic words such as fix, implement, modify and change are not methods either.',
].join("\n");

export const CONFLICT_CHECK_SYSTEM_PROMPT = [
  'Each request holds one sentence from a change request and the entries drafted for it. Reply with exactly one JSON object {"entries":[{"entry":integer,"required":string,"entrySays":string,"conflict":boolean}]} and nothing else, with one object per entry.',
  "required: the state the sentence requires, in a few words. A test name in the sentence states behaviour that must hold.",
  'entrySays: the state the entry leads to or expects, in a few words, taken from the entry alone. Resolve each alternative joined by "or" separately.',
  "conflict is true when the two states cannot both be true, for the whole entry or for any one of its alternatives or expected results. An entry about another aspect is not a conflict.",
].join("\n");

export const methodCheckSchema = {
  type: "object",
  required: ["required", "entries"],
  additionalProperties: false,
  properties: {
    required: {
      type: "array",
      items: {
        type: "object",
        required: ["sentence", "state"],
        additionalProperties: false,
        properties: { sentence: { type: "string" }, state: { type: "string" } },
      },
    },
    entries: {
      type: "array",
      items: {
        type: "object",
        required: ["entry", "addedMethod"],
        additionalProperties: false,
        properties: {
          entry: { type: "integer" },
          addedMethod: { type: "string" },
        },
      },
    },
  },
};

export const conflictCheckSchema = {
  type: "object",
  required: ["entries"],
  additionalProperties: false,
  properties: {
    entries: {
      type: "array",
      items: {
        type: "object",
        required: ["entry", "required", "entrySays", "conflict"],
        additionalProperties: false,
        properties: {
          entry: { type: "integer" },
          required: { type: "string" },
          entrySays: { type: "string" },
          conflict: { type: "boolean" },
        },
      },
    },
  },
};

export const groundingSchema = {
  type: "object",
  required: ["supported"],
  additionalProperties: false,
  properties: { supported: supportedSchema },
};

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("invalid draft check");
  return value as Record<string, unknown>;
}

// Each entry index must be answered exactly once and within range.
function answeredEntries(values: unknown[], entryCount: number): number[] {
  const entries = values.map((value) => {
    const record = objectOf(value);
    if (!Number.isInteger(record.entry)) throw new Error("invalid draft check");
    return record.entry as number;
  });
  if (
    entries.length !== entryCount ||
    new Set(entries).size !== entryCount ||
    entries.some((entry) => entry < 0 || entry >= entryCount)
  )
    throw new Error("invalid draft check");
  return entries;
}

const quotedWords = /[「『"“”'‘’]/;

// Picks the request sentence the conflict check uses: a verbatim sentence
// naming a quoted test or behaviour, else the first verbatim sentence.
export function requirementSentence(
  reply: Record<string, unknown>,
  request: string,
): string {
  if (!Array.isArray(reply.required)) throw new Error("invalid draft check");
  const verbatim = reply.required
    .map((value) => {
      const record = objectOf(value);
      if (
        typeof record.sentence !== "string" ||
        typeof record.state !== "string"
      )
        throw new Error("invalid draft check");
      return record.sentence;
    })
    .filter((sentence) => sentence.trim() !== "" && request.includes(sentence));
  const chosen =
    verbatim.find((sentence) => quotedWords.test(sentence)) ?? verbatim[0];
  if (chosen === undefined) throw new Error("invalid draft check");
  return chosen;
}

export function checkedMethods(
  reply: Record<string, unknown>,
  entryCount: number,
  request: string,
): { sentence: string; addedMethods: string[] } {
  if (!Array.isArray(reply.entries)) throw new Error("invalid draft check");
  const entries = reply.entries;
  answeredEntries(entries, entryCount);
  const addedMethods = new Array<string>(entryCount).fill("");
  for (const value of entries) {
    const record = objectOf(value);
    if (
      Object.keys(record).length !== 2 ||
      typeof record.addedMethod !== "string"
    )
      throw new Error("invalid draft check");
    addedMethods[record.entry as number] = record.addedMethod;
  }
  return { sentence: requirementSentence(reply, request), addedMethods };
}

// Returns the indexes of entries whose conflict is true.
export function checkedConflicts(
  reply: Record<string, unknown>,
  entryCount: number,
): Set<number> {
  if (!Array.isArray(reply.entries)) throw new Error("invalid draft check");
  const entries = reply.entries;
  answeredEntries(entries, entryCount);
  const conflicting = new Set<number>();
  for (const value of entries) {
    const record = objectOf(value);
    if (
      typeof record.required !== "string" ||
      typeof record.entrySays !== "string" ||
      typeof record.conflict !== "boolean"
    )
      throw new Error("invalid draft check");
    if (record.conflict) conflicting.add(record.entry as number);
  }
  return conflicting;
}

// Why a method-check entry is dropped, or undefined when it is kept. A method
// the cited section states word for word is kept.
export function methodDropReason(
  category: string,
  addedMethod: string,
  citedBodies: string[],
): string | undefined {
  if (category !== "requirement" && category !== "affected_scope")
    return undefined;
  const method = addedMethod.trim();
  if (method === "") return undefined;
  if (citedBodies.some((body) => body.includes(method))) return undefined;
  return "names a way to make the change that the request does not name";
}
