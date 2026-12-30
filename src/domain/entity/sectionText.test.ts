import { describe, expect, it } from "vitest";

import { isCitableQuote } from "./sectionText";

describe("isCitableQuote", () => {
  it.each([
    {
      name: "exact",
      body: "Before: This is a complete sentence. After.",
      quote: "This is a complete sentence.",
      expected: true,
    },
    {
      name: "spanning a line break",
      body: "A complete\nsentence spans lines.",
      quote: "A complete\nsentence spans lines.",
      expected: true,
    },
    {
      name: "normalized whitespace",
      body: "A complete\n\tsentence　spans lines.",
      quote: "A complete sentence spans lines.",
      expected: true,
    },
    {
      name: "changed character",
      body: "This is a complete sentence.",
      quote: "This is a complete sentenca.",
      expected: false,
    },
    {
      name: "heading",
      body: "## 変更履歴",
      quote: "## 変更履歴",
      expected: false,
    },
    {
      name: "long heading",
      body: "## A long markdown heading",
      quote: "## A long markdown heading",
      expected: false,
    },
    {
      name: "fourteen characters",
      body: "12345678901234",
      quote: "12345678901234",
      expected: false,
    },
    {
      name: "fifteen characters",
      body: "123456789012345",
      quote: "123456789012345",
      expected: true,
    },
    {
      name: "empty",
      body: "This is a complete sentence.",
      quote: "",
      expected: false,
    },
    {
      name: "absent",
      body: "This is a complete sentence.",
      quote: "An entirely different sentence.",
      expected: false,
    },
  ])("checks $name", ({ body, quote, expected }) => {
    expect(isCitableQuote(body, quote)).toBe(expected);
  });
});
