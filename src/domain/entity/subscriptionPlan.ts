import { DomainError } from "./domainError";

export const SUBSCRIPTION_PLAN_CODES = ["small", "middle", "large"] as const;
export type SubscriptionPlanCode = (typeof SUBSCRIPTION_PLAN_CODES)[number];

export type SubscriptionPlan = {
  code: SubscriptionPlanCode;
  taxIncludedPriceJpy: number;
  userLimit: number;
  monthlyAiDraftLimit: number;
};

export const SUBSCRIPTION_PLANS: Record<
  SubscriptionPlanCode,
  SubscriptionPlan
> = {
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
};

export function subscriptionPlanTaxExcludedPriceJpy(
  plan: SubscriptionPlan,
): number {
  const taxExcludedPriceJpy = (plan.taxIncludedPriceJpy * 10) / 11;
  if (!Number.isInteger(taxExcludedPriceJpy)) {
    throw new DomainError("invalid", "税抜価格が整数ではありません");
  }
  return taxExcludedPriceJpy;
}
