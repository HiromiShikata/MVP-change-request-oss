import { describe, expect, it } from "vitest";

import {
  SUBSCRIPTION_PLANS,
  subscriptionPlanTaxExcludedPriceJpy,
} from "@/domain/entity/subscriptionPlan";

describe("subscription plan", () => {
  it("provides the monthly tax-included prices and limits", () => {
    expect(SUBSCRIPTION_PLANS).toEqual({
      small: {
        code: "small",
        taxIncludedPriceJpy: 33_000,
        userLimit: 5,
        monthlyAiDraftLimit: 100,
      },
      middle: {
        code: "middle",
        taxIncludedPriceJpy: 88_000,
        userLimit: 20,
        monthlyAiDraftLimit: 500,
      },
      large: {
        code: "large",
        taxIncludedPriceJpy: 165_000,
        userLimit: 50,
        monthlyAiDraftLimit: 1_500,
      },
    });
  });

  it.each([
    ["small", 30_000],
    ["middle", 80_000],
    ["large", 150_000],
  ] as const)("derives the tax-excluded price for %s", (code, expected) => {
    expect(subscriptionPlanTaxExcludedPriceJpy(SUBSCRIPTION_PLANS[code])).toBe(
      expected,
    );
  });

  it("rejects a tax-included amount whose tax-excluded result is not an integer", async () => {
    const { DomainError } = await import("@/domain/entity/domainError");
    expect(() =>
      subscriptionPlanTaxExcludedPriceJpy({
        code: "small",
        taxIncludedPriceJpy: 1,
        userLimit: 1,
        monthlyAiDraftLimit: 1,
      }),
    ).toThrow(DomainError);
  });
});
