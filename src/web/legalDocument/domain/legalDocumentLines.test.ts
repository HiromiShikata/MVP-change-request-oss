import { describe, expect, it } from "vitest";

import { legalDocumentFieldsOf } from "./legalDocumentFieldValues";
import {
  fillLegalDocumentLines,
  formatLegalDocumentDate,
  LEGAL_DOCUMENT_APPROVED_TEXTS,
  LEGAL_DOCUMENT_EFFECTIVE_DATE_FIELD,
  LEGAL_DOCUMENT_OPERATING_ENVIRONMENT_FIELD,
  LEGAL_DOCUMENT_TRANSMISSION_FIELD,
  type LegalDocumentEffectiveDate,
  type LegalDocumentFields,
  splitApprovedText,
} from "./legalDocumentLines";

const setDate: LegalDocumentEffectiveDate = {
  status: "set",
  date: "2027-04-01",
};

describe("formatLegalDocumentDate", () => {
  it.each([
    { effectiveDate: "2027-04-01", expected: "2027年4月1日" },
    { effectiveDate: "2028-12-31", expected: "2028年12月31日" },
  ])("formats $effectiveDate as $expected", ({ effectiveDate, expected }) => {
    expect(formatLegalDocumentDate(effectiveDate)).toBe(expected);
  });
});

describe("fillLegalDocumentLines", () => {
  const fields: LegalDocumentFields = legalDocumentFieldsOf(setDate);

  it.each([
    {
      name: "terms of service",
      approvedText: LEGAL_DOCUMENT_APPROVED_TEXTS.termsOfService,
      bracketCount: 1,
    },
    {
      name: "privacy policy",
      approvedText: LEGAL_DOCUMENT_APPROVED_TEXTS.privacyPolicy,
      bracketCount: 2,
    },
    {
      name: "specified commercial transactions notice",
      approvedText:
        LEGAL_DOCUMENT_APPROVED_TEXTS.specifiedCommercialTransactions,
      bracketCount: 1,
    },
  ])(
    "changes only the three fields of the $name, character for character",
    ({ approvedText, bracketCount }) => {
      const expectedText = approvedText
        .replaceAll(LEGAL_DOCUMENT_EFFECTIVE_DATE_FIELD, "2027年4月1日")
        .replaceAll(LEGAL_DOCUMENT_TRANSMISSION_FIELD, "下記の一覧")
        .replaceAll(
          LEGAL_DOCUMENT_OPERATING_ENVIRONMENT_FIELD,
          fields.operatingEnvironment,
        );
      const rendered = fillLegalDocumentLines(approvedText, fields).map(
        (line) => line.text,
      );

      expect(rendered).toEqual(splitApprovedText(expectedText));
      expect(approvedText.split("[").length - 1).toBe(bracketCount);
    },
  );

  it("places the external transmission list after the line that refers to it", () => {
    const lines = fillLegalDocumentLines(
      LEGAL_DOCUMENT_APPROVED_TEXTS.privacyPolicy,
      fields,
    );
    const listLines = lines.filter((line) => line.items.length > 0);

    expect(listLines).toHaveLength(1);
    expect(listLines[0]?.text).toContain("下記の一覧のとおりです。");
    expect(listLines[0]?.items).toEqual(fields.externalTransmissions);
  });

  it.each([
    {
      name: "loading shows a waiting label",
      effectiveDate: { status: "loading" } as LegalDocumentEffectiveDate,
      expected: "本規約は，確認中の日から施行します。",
    },
    {
      name: "unset shows that the date is undecided",
      effectiveDate: { status: "unset" } as LegalDocumentEffectiveDate,
      expected: "本規約は，未定の日から施行します。",
    },
    {
      name: "failed shows that the date is undecided",
      effectiveDate: { status: "failed" } as LegalDocumentEffectiveDate,
      expected: "本規約は，未定の日から施行します。",
    },
    {
      name: "set shows the formatted date",
      effectiveDate: setDate,
      expected: "本規約は，2027年4月1日から施行します。",
    },
  ])("$name", ({ effectiveDate, expected }) => {
    const lines = fillLegalDocumentLines(
      LEGAL_DOCUMENT_APPROVED_TEXTS.termsOfService,
      legalDocumentFieldsOf(effectiveDate),
    );
    expect(lines.some((line) => line.text.includes(expected))).toBe(true);
  });

  it("throws when the approved text holds a field the fill does not know", () => {
    expect(() =>
      fillLegalDocumentLines("本規約は，[販売価格]から施行します。", fields),
    ).toThrow("legal document field is not filled: [販売価格]");
  });
});
