import { describe, expect, it } from "vitest";

import {
  type SignUpApplication,
  signUpApplicationTokenIsExpired,
  signUpConsentCheck,
} from "@/domain/entity/signUpApplication";

const versions = {
  terms_of_service: "2026-12-01",
  privacy_policy: "2026-12-01",
} as const;

describe("signUpConsentCheck", () => {
  it.each([
    {
      name: "both documents at the current version",
      consents: [
        {
          documentKind: "terms_of_service" as const,
          documentVersion: "2026-12-01",
        },
        {
          documentKind: "privacy_policy" as const,
          documentVersion: "2026-12-01",
        },
      ],
      expected: "ok",
    },
    {
      name: "no consent at all",
      consents: [],
      expected: "missing",
    },
    {
      name: "only the terms of service",
      consents: [
        {
          documentKind: "terms_of_service" as const,
          documentVersion: "2026-12-01",
        },
      ],
      expected: "missing",
    },
    {
      name: "only the privacy policy",
      consents: [
        {
          documentKind: "privacy_policy" as const,
          documentVersion: "2026-12-01",
        },
      ],
      expected: "missing",
    },
    {
      name: "terms of service at an older version",
      consents: [
        {
          documentKind: "terms_of_service" as const,
          documentVersion: "2026-11-01",
        },
        {
          documentKind: "privacy_policy" as const,
          documentVersion: "2026-12-01",
        },
      ],
      expected: "outdated",
    },
    {
      name: "privacy policy at a newer version than the current one",
      consents: [
        {
          documentKind: "terms_of_service" as const,
          documentVersion: "2026-12-01",
        },
        {
          documentKind: "privacy_policy" as const,
          documentVersion: "2027-01-01",
        },
      ],
      expected: "outdated",
    },
  ])("returns $expected for $name", ({ consents, expected }) => {
    expect(signUpConsentCheck(consents, versions)).toBe(expected);
  });
});

describe("signUpApplicationTokenIsExpired", () => {
  const expiresAt = "2026-12-29T00:00:00.000Z";
  const application = { tokenExpiresAt: expiresAt } as SignUpApplication;
  it.each([
    { now: "2026-12-28T23:59:59.999Z", expected: false },
    { now: "2026-12-29T00:00:00.000Z", expected: true },
    { now: "2026-12-29T00:00:00.001Z", expected: true },
  ])("is $expected at $now", ({ now, expected }) => {
    expect(signUpApplicationTokenIsExpired(application, new Date(now))).toBe(
      expected,
    );
  });
});
