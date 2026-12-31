import { describe, expect, it } from "vitest";

import {
  type LegalDocumentEffectiveDateSetting,
  legalDocumentVersionsOf,
  parseLegalDocumentEffectiveDate,
} from "./legalDocument";

describe("parseLegalDocumentEffectiveDate", () => {
  const cases: {
    name: string;
    input: string | null;
    expected: LegalDocumentEffectiveDateSetting;
  }[] = [
    {
      name: "null is missing",
      input: null,
      expected: { status: "missing" },
    },
    {
      name: "blank is missing",
      input: "   ",
      expected: { status: "missing" },
    },
    {
      name: "a real calendar date is set",
      input: "2027-01-01",
      expected: { status: "set", effectiveDate: "2027-01-01" },
    },
    {
      name: "a leap day in a leap year is set",
      input: "2028-02-29",
      expected: { status: "set", effectiveDate: "2028-02-29" },
    },
    {
      name: "a leap day in a common year is invalid",
      input: "2027-02-29",
      expected: { status: "invalid", value: "2027-02-29" },
    },
    {
      name: "a month above 12 is invalid",
      input: "2027-13-01",
      expected: { status: "invalid", value: "2027-13-01" },
    },
    {
      name: "a slash separator is invalid",
      input: "2027/01/01",
      expected: { status: "invalid", value: "2027/01/01" },
    },
    {
      name: "a timestamp is invalid",
      input: "2027-01-01T00:00:00Z",
      expected: { status: "invalid", value: "2027-01-01T00:00:00Z" },
    },
  ];

  it.each(cases)("$name", ({ input, expected }) => {
    expect(parseLegalDocumentEffectiveDate(input)).toEqual(expected);
  });
});

describe("legalDocumentVersionsOf", () => {
  it("uses the effective date as the version of every legal document kind", () => {
    expect(legalDocumentVersionsOf("2027-01-01")).toEqual({
      terms_of_service: "2027-01-01",
      privacy_policy: "2027-01-01",
    });
  });
});
