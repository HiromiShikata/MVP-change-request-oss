import { describe, expect, it } from "vitest";

import {
  legalDocumentEffectiveDateResponse,
  legalDocumentEffectiveDateSettingOf,
} from "./legalDocumentEffectiveDate";

describe("legalDocumentEffectiveDateSettingOf", () => {
  it.each([
    {
      name: "unset variable is missing",
      env: {},
      expected: { status: "missing" },
    },
    {
      name: "a real date is set",
      env: { LEGAL_DOCUMENTS_EFFECTIVE_DATE: "2027-04-01" },
      expected: { status: "set", effectiveDate: "2027-04-01" },
    },
    {
      name: "an impossible date is invalid",
      env: { LEGAL_DOCUMENTS_EFFECTIVE_DATE: "2027-04-31" },
      expected: { status: "invalid", value: "2027-04-31" },
    },
  ])("$name", ({ env, expected }) => {
    expect(legalDocumentEffectiveDateSettingOf(env)).toEqual(expected);
  });
});

describe("legalDocumentEffectiveDateResponse", () => {
  it("returns null while the effective date is not configured", async () => {
    const response = legalDocumentEffectiveDateResponse({});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ effectiveDate: null });
  });

  it("returns the configured effective date", async () => {
    const response = legalDocumentEffectiveDateResponse({
      LEGAL_DOCUMENTS_EFFECTIVE_DATE: "2027-04-01",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ effectiveDate: "2027-04-01" });
  });

  it("throws when the configured value is not a real date, so the error is reported", () => {
    expect(() =>
      legalDocumentEffectiveDateResponse({
        LEGAL_DOCUMENTS_EFFECTIVE_DATE: "2027-02-30",
      }),
    ).toThrow(
      "LEGAL_DOCUMENTS_EFFECTIVE_DATE is not a real YYYY-MM-DD date: 2027-02-30",
    );
  });
});
