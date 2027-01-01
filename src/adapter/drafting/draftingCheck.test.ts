import { describe, expect, it } from "vitest";

import { checkedDraft, checkSchema } from "./draftingCheck";

const items = ["first", "second"];

const validReply = {
  requestedOutcome:
    "The requested state remains enabled and the failure stops.",
  verdicts: [
    { entry: 0, conflictingClause: "", contradicting: false },
    {
      entry: 1,
      conflictingClause: "The requested state is removed.",
      contradicting: true,
    },
  ],
  supported: [],
};

describe("checkedDraft", () => {
  it("uses every verdict and drops only contradicting entries", () => {
    const checked = checkedDraft(validReply, items, "Test provider");

    expect(checked.select(items)).toEqual(["first"]);
  });

  it.each([
    {
      name: "missing requested outcome",
      reply: { ...validReply, requestedOutcome: undefined },
    },
    {
      name: "blank requested outcome",
      reply: { ...validReply, requestedOutcome: "  " },
    },
    { name: "missing verdicts", reply: { ...validReply, verdicts: undefined } },
    {
      name: "verdicts is not an array",
      reply: { ...validReply, verdicts: "no" },
    },
    {
      name: "malformed verdict",
      reply: {
        ...validReply,
        verdicts: [{ entry: 0, conflictingClause: "", contradicting: "no" }],
      },
    },
    {
      name: "item has no verdict",
      reply: { ...validReply, verdicts: [validReply.verdicts[0]] },
    },
    {
      name: "item has duplicate verdicts",
      reply: {
        ...validReply,
        verdicts: [...validReply.verdicts, validReply.verdicts[0]],
      },
    },
    {
      name: "verdict entry is out of range",
      reply: {
        ...validReply,
        verdicts: [
          ...validReply.verdicts,
          { entry: 2, conflictingClause: "", contradicting: false },
        ],
      },
    },
  ])("rejects $name", ({ reply }) => {
    expect(() => checkedDraft(reply, items, "Test provider")).toThrow(
      "invalid draft check",
    );
  });

  it("rejects a reply that contradicts every item", () => {
    expect(() =>
      checkedDraft(
        {
          requestedOutcome: "Keep the requested state.",
          verdicts: items.map((_, entry) => ({
            entry,
            conflictingClause: "The requested state is removed.",
            contradicting: true,
          })),
          supported: [],
        },
        items,
        "Test provider",
      ),
    ).toThrow("Test provider drafted no item consistent with the request");
  });
});

describe("checkSchema", () => {
  it("requires the outcome and per-entry verdicts before supported citations", () => {
    expect(checkSchema.required).toEqual([
      "requestedOutcome",
      "verdicts",
      "supported",
    ]);
    expect(checkSchema.properties).toMatchObject({
      requestedOutcome: { type: "string" },
      verdicts: {
        type: "array",
        items: {
          type: "object",
          required: ["entry", "conflictingClause", "contradicting"],
        },
      },
    });
    expect(checkSchema.properties).not.toHaveProperty("contradicting");
  });
});
