import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import {
  isCitableQuote,
  sectionTextExcerpt,
  sectionTextSplit,
} from "./sectionText";

describe("sectionTextSplit", () => {
  it.each([
    {
      name: "paragraph boundary",
      text: "alpha one\n\nbeta two",
      maximumCharacters: 14,
      expected: ["alpha one", "beta two"],
    },
    {
      name: "line boundary",
      text: "alpha one\nbeta two\ngamma three",
      maximumCharacters: 18,
      expected: ["alpha one\nbeta two", "gamma three"],
    },
    {
      name: "sentence boundary",
      text: "First sentence. Second sentence! Third sentence?",
      maximumCharacters: 27,
      expected: ["First sentence.", "Second sentence!", "Third sentence?"],
    },
    {
      name: "ASCII word boundary",
      text: "alpha beta gamma delta",
      maximumCharacters: 12,
      expected: ["alpha beta", "gamma delta"],
    },
    {
      name: "Japanese word boundary",
      text: "これは日本語の文章です",
      maximumCharacters: 8,
      expected: ["これは日本語の", "文章です"],
    },
    {
      name: "over-long identifier",
      text: "prefix very_long_identifier suffix",
      maximumCharacters: 12,
      expected: ["prefix", "very_long_id", "entifier", "suffix"],
    },
    {
      name: "over-long inline code",
      text: "before `very_long_identifier` after",
      maximumCharacters: 18,
      expected: ["before", "`very_long_identif", "ier` after"],
    },
    {
      name: "long fenced code block only cuts on lines",
      text: "```\nline one\nline two\nline three\n```",
      maximumCharacters: 20,
      expected: ["```\nline one", "line two\nline three", "```"],
    },
    {
      name: "indentation is preserved",
      text: "  first line\n    indented line\n\n  second paragraph",
      maximumCharacters: 31,
      expected: ["  first line\n    indented line", "  second paragraph"],
    },
  ])("splits at $name", ({ text, maximumCharacters, expected }) => {
    expect(text.length).toBeGreaterThan(maximumCharacters);
    expect(sectionTextSplit(text, maximumCharacters)).toEqual(expected);
  });

  it("returns no pieces for blank text", () => {
    expect(sectionTextSplit(" \n\n ", 10)).toEqual([]);
  });

  it("keeps a fenced code block that fits in one piece", () => {
    const text = "before\n```\nconst value = 1;\n```\nafter";
    expect(text.length).toBeLessThanOrEqual(40);
    expect(sectionTextSplit(text, 40)).toEqual([text]);
  });

  it("keeps a blank line in one piece when the text fits", () => {
    const text = "first paragraph\n\nsecond paragraph";
    expect(text.length).toBeLessThanOrEqual(40);
    expect(sectionTextSplit(text, 40)).toEqual([text]);
  });

  it("keeps all non-whitespace content in order", () => {
    const text = "alpha `code value`\n\n日本語 beta https://example.test/a";
    const pieces = sectionTextSplit(text, 12);
    expect(pieces.join(" ").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  });

  it.each([
    { name: "ideographic space", whitespace: "\u3000" },
    { name: "tab", whitespace: "\t" },
    { name: "non-breaking space", whitespace: "\u00a0" },
  ])("makes progress after leading $name", async ({ whitespace }) => {
    const pieces = runInNewContext(
      "sectionTextSplit(input, 2000)",
      {
        input: `${whitespace}${"a".repeat(3000)}`,
        sectionTextSplit,
      },
      { timeout: 4000 },
    ) as string[];

    expect(pieces.every((piece) => piece.length <= 2000)).toBe(true);
  });

  it.each([
    { name: "a long identifier", text: "x".repeat(5000) },
    {
      name: "an over-long inline code span",
      text: `before \`${"x".repeat(5000)}\` after`,
    },
  ])("splits $name at the maximum without losing content", ({ text }) => {
    const maximumCharacters = 2000;
    const pieces = sectionTextSplit(text, maximumCharacters);

    expect(pieces.every((piece) => piece.length <= maximumCharacters)).toBe(
      true,
    );
    expect(pieces.join(" ").replace(/\s/gu, "")).toBe(text.replace(/\s/gu, ""));
  });

  it.each([
    {
      name: "starts in the second half of a window and contains a blank line",
      text: "prefix text padding x\n```\nline one\n\nline two\n```\nafter",
      maximumCharacters: 40,
      fencedCodeBlock: "```\nline one\n\nline two\n```",
    },
    {
      name: "crosses the window after a heading",
      text: "# Heading\n\nintroductory text\n```ts\nconst uniqueValue = 1;\n```\nending text",
      maximumCharacters: 48,
      fencedCodeBlock: "```ts\nconst uniqueValue = 1;\n```",
    },
  ])(
    "keeps a short fenced code block whole when splitting at $name",
    ({ text, maximumCharacters, fencedCodeBlock }) => {
      expect(fencedCodeBlock.length).toBeLessThanOrEqual(maximumCharacters);

      for (const piece of sectionTextSplit(text, maximumCharacters)) {
        const containsPartOfBlock = fencedCodeBlock
          .split("\n")
          .some((line) => line.length > 0 && piece.includes(line));

        if (containsPartOfBlock) {
          expect(piece).toContain(fencedCodeBlock);
        }
      }
    },
  );

  it.each([
    { text: "", maximumCharacters: 3, expected: "" },
    { text: "\n  \n", maximumCharacters: 3, expected: "" },
    {
      text: "first paragraph\n\nsecond paragraph",
      maximumCharacters: 18,
      expected: "first paragraph",
    },
  ])(
    "returns the first piece as an excerpt",
    ({ text, maximumCharacters, expected }) => {
      expect(sectionTextExcerpt(text, maximumCharacters)).toBe(expected);
    },
  );

  it.each([
    {
      name: "starts in the second half of a window and contains a blank line",
      text: "prefix text padding x\n```\nline one\n\nline two\n```\nafter",
      maximumCharacters: 40,
      fencedCodeBlock: "```\nline one\n\nline two\n```",
    },
    {
      name: "crosses the window after a heading",
      text: "# Heading\n\nintroductory text\n```ts\nconst uniqueValue = 1;\n```\nending text",
      maximumCharacters: 48,
      fencedCodeBlock: "```ts\nconst uniqueValue = 1;\n```",
    },
  ])(
    "keeps a short fenced code block whole in an excerpt when it is included at $name",
    ({ text, maximumCharacters, fencedCodeBlock }) => {
      expect(fencedCodeBlock.length).toBeLessThanOrEqual(maximumCharacters);

      const excerpt = sectionTextExcerpt(text, maximumCharacters);
      const containsPartOfBlock = fencedCodeBlock
        .split("\n")
        .some((line) => line.length > 0 && excerpt.includes(line));

      if (containsPartOfBlock) {
        expect(excerpt).toContain(fencedCodeBlock);
      }
    },
  );
});

describe("isCitableQuote", () => {
  it.each([
    {
      name: "fenced hash line",
      body: "```sh\n# set the production key through an environment variable\n```",
      quote: "# set the production key through an environment variable",
      expected: true,
    },
    {
      name: "fenced hash line shorter than fifteen",
      body: "```sh\n# set key\n```",
      quote: "# set key",
      expected: true,
    },
    {
      name: "fenced hash text absent from the fence",
      body: "```sh\n# other comment\n```",
      quote: "# set the production key",
      expected: false,
    },
    {
      name: "heading outside a fence with the same text as a fenced line",
      body: "# Production key guide\n\n```sh\n# set key\n```",
      quote: "# Production key guide",
      expected: false,
    },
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
      name: "fourteen characters inside a sentence",
      body: "Before 12345678901234 after.",
      quote: "12345678901234",
      expected: false,
    },
    {
      name: "short Japanese sentence",
      body: "導入は2週間です。",
      quote: "導入は2週間です。",
      expected: true,
    },
    {
      name: "short English sentence",
      body: "Go live now. Support is extra.",
      quote: "Go live now.",
      expected: true,
    },
    {
      name: "short bullet line",
      body: "- 導入は2週間です\n- 保守は別途です",
      quote: "- 導入は2週間です",
      expected: true,
    },
    {
      name: "word inside a sentence",
      body: "導入は2週間です。",
      quote: "導入",
      expected: false,
    },
    {
      name: "heading text without its marker",
      body: "## 変更履歴\n本文です。",
      quote: "変更履歴",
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
