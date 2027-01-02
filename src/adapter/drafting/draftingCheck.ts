import { isCitableQuote } from "../../domain/entity/sectionText";

const SUPPORTED_RULE =
  "supported lists objects with pair, claim and quote for pairs whose cited sentence states the entry's own claim. Copy the claim verbatim from the entry and copy the supporting sentence character for character as quote. The same product or feature name, a neighbouring feature, another operation on the same data, or tests for an implementation entry are not support. For an entry that names more than one piece of work, the claim must include all of them and the quoted sentence must state all of them. Apply this rule to every category, including estimate. Leave the pair out when in doubt.";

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
    required: ["pair", "claim", "quote"],
    additionalProperties: false,
    properties: {
      pair: { type: "integer" },
      claim: { type: "string" },
      quote: { type: "string" },
    },
  },
};

export function validSupported(
  value: unknown,
): value is { pair: number; claim?: string; quote: string }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        Number.isInteger(entry.pair) &&
        (entry.claim === undefined || typeof entry.claim === "string") &&
        typeof entry.quote === "string",
    )
  );
}

const NAME_WORDS =
  /[A-Za-z][A-Za-z0-9_]*|[\p{Script=Han}々]+|[\p{Script=Katakana}ー]+/gu;
const GENERIC_NAME_WORDS = /画面|処理|機能|関連|帳票|データ/gu;

function coveredBy(word: string, sentence: string): boolean {
  if (/^[^\p{Script=Han}々]/u.test(word))
    return sentence.toLowerCase().includes(word.toLowerCase());
  const reachable = [true];
  for (let end = 2; end <= word.length; end += 1)
    for (let start = 0; start <= end - 2; start += 1)
      if (reachable[start] && sentence.includes(word.slice(start, end)))
        reachable[end] = true;
  return reachable[word.length] === true;
}

export function isWrittenName(name: string, texts: string[]): boolean {
  if (texts.some((text) => text.includes(name))) return true;
  const words = (name.match(NAME_WORDS) ?? [])
    .flatMap((run) => run.split(GENERIC_NAME_WORDS))
    .filter((word) => word.length >= 2);
  const sentences = texts.flatMap((text) => text.split(/[。\n]/));
  return (
    words.length > 0 &&
    words.every((word) =>
      sentences.some((sentence) => coveredBy(word, sentence)),
    )
  );
}

const JOINED_WORKS =
  /および|及び|ならびに|並びに|かつ|し、|(?<=[\p{Script=Han}\p{Script=Katakana}ーA-Za-z0-9])と(?=[\p{Script=Han}\p{Script=Katakana}A-Za-z0-9])/u;

export function claimsEveryWork(content: string, claim: string): boolean {
  const works = content.replace(/。\s*$/, "").split(JOINED_WORKS);
  return works.length < 2 || works.every((work) => claim.includes(work.trim()));
}

export function isOwnClaim(
  entry: { category: string; content: string } | undefined,
  claim: string | undefined,
): boolean {
  return (
    entry !== undefined &&
    claim !== undefined &&
    claim.trim() !== "" &&
    entry.content.includes(claim) &&
    (entry.category !== "estimate" || claimsEveryWork(entry.content, claim))
  );
}

export function methodSectionAt<T>(
  sections: T[],
  section: number,
): T | undefined {
  return section >= 0 ? sections[section] : undefined;
}

export class MalformedDraftReplyError extends Error {}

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
        (Object.keys(verdict).length !== 3 &&
          Object.keys(verdict).length !== 4) ||
        !Object.hasOwn(verdict, "entry") ||
        !Object.hasOwn(verdict, "conflictingClause") ||
        !Object.hasOwn(verdict, "contradicting") ||
        !Number.isInteger(verdict.entry) ||
        typeof verdict.conflictingClause !== "string" ||
        typeof verdict.contradicting !== "boolean" ||
        (verdict.unwrittenTargets !== undefined &&
          (!Array.isArray(verdict.unwrittenTargets) ||
            verdict.unwrittenTargets.some(
              (target: unknown) => typeof target !== "string",
            ))),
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
    verdicts: verdicts as {
      entry: number;
      conflictingClause: string;
      contradicting: boolean;
      unwrittenTargets?: string[];
    }[],
    select: (checkedItems: T[]) =>
      checkedItems.filter((_, entry) => !contradicting.has(entry)),
  };
}

export function citationCheckPayload(
  request: string,
  items: { category: string; content: string; sectionIds: string[] }[],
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
      entries: items.map((item, entry) => ({
        entry,
        category: item.category,
        content: item.content,
      })),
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
  'You check drafted entries against cited document sections. Reply with exactly one JSON object {"supported":[{"pair":integer,"claim":string,"quote":string}]} and nothing else.',
  SUPPORTED_RULE,
].join("\n");

export const METHOD_CHECK_SYSTEM_PROMPT = [
  'You check one change request and the drafted entries made for it. Reply with exactly one JSON object {"required":[{"sentence":string,"state":string}],"entries":[{"entry":integer,"addedMethod":string,"section":integer,"quote":string,"unwrittenTargets":string[]}]} and nothing else, with one object per entry.',
  "required: list the one to four sentences of the request that say what must hold when the work is done: the goal, and every quoted test name, which states behaviour that must hold. Copy each sentence character for character from the request. state says in a few words what it requires of the product. When the sentence names a test, state is the behaviour the test name describes, never that the test passes or its failure is fixed.",
  'addedMethod: for entries of category requirement or affected_scope, the words of the entry that name a way of making the change (a command, merge style, design or setting to switch to) that the request does not name as the way to do it, even when it is one of several alternatives or looks reasonable. Otherwise "". If a supplied section states that method, section is its integer and quote is the sentence copied verbatim; otherwise section is -1 and quote is "". unwrittenTargets contains words copied verbatim from the entry that name a screen, report or data absent from the request and all supplied sections. Investigating, fixing the cause, adding tests, verifying the end state and naming a file, step or component are not methods. Generic words such as fix, implement, modify and change are not methods either.',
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
        required: [
          "entry",
          "addedMethod",
          "section",
          "quote",
          "unwrittenTargets",
        ],
        additionalProperties: false,
        properties: {
          entry: { type: "integer" },
          addedMethod: { type: "string" },
          section: { type: "integer" },
          quote: { type: "string" },
          unwrittenTargets: { type: "array", items: { type: "string" } },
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
): {
  sentence: string;
  addedMethods: string[];
  entries: { section: number; quote: string; unwrittenTargets: string[] }[];
} {
  if (!Array.isArray(reply.entries)) throw new Error("invalid draft check");
  const entries = reply.entries;
  answeredEntries(entries, entryCount);
  const addedMethods = new Array<string>(entryCount).fill("");
  const checkedEntries = new Array(entryCount).fill(null).map(() => ({
    section: -1,
    quote: "",
    unwrittenTargets: [] as string[],
  }));
  for (const value of entries) {
    const record = objectOf(value);
    if (typeof record.addedMethod !== "string")
      throw new Error("invalid draft check");
    if (record.section !== undefined && !Number.isInteger(record.section))
      throw new Error("invalid draft check");
    if (record.quote !== undefined && typeof record.quote !== "string")
      throw new Error("invalid draft check");
    if (
      record.unwrittenTargets !== undefined &&
      (!Array.isArray(record.unwrittenTargets) ||
        record.unwrittenTargets.some(
          (target: unknown) => typeof target !== "string",
        ))
    )
      throw new Error("invalid draft check");
    addedMethods[record.entry as number] = record.addedMethod;
    checkedEntries[record.entry as number] = {
      section: typeof record.section === "number" ? record.section : -1,
      quote: typeof record.quote === "string" ? record.quote : "",
      unwrittenTargets: Array.isArray(record.unwrittenTargets)
        ? record.unwrittenTargets
        : [],
    };
  }
  return {
    sentence: requirementSentence(reply, request),
    addedMethods,
    entries: checkedEntries,
  };
}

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

export function methodDropReason(
  category: string,
  addedMethod: string,
  citedBodies: string[],
  sectionBody?: string,
  sectionQuote?: string,
): string | undefined {
  if (category !== "requirement" && category !== "affected_scope")
    return undefined;
  const method = addedMethod.trim();
  if (method === "") return undefined;
  if (
    sectionBody !== undefined &&
    sectionQuote !== undefined &&
    isCitableQuote(sectionBody, sectionQuote)
  )
    return undefined;
  if (citedBodies.some((body) => body.includes(method))) return undefined;
  return "names a way to make the change that the request does not name";
}
