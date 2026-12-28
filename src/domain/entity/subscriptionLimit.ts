import type { Subscription } from "./subscription";
import { SUBSCRIPTION_PLANS } from "./subscriptionPlan";

export type SubscriptionLimitDecision =
  | { allowed: true }
  | { allowed: false; reason: "user_limit_reached"; limit: number }
  | {
      allowed: false;
      reason: "ai_draft_limit_reached";
      limit: number;
      resetsAt: string | null;
    };

export function subscriptionUserAdditionDecide(input: {
  subscription: Subscription | null;
  currentUserCount: number;
}): SubscriptionLimitDecision {
  if (input.subscription === null) return { allowed: true };
  const limit = SUBSCRIPTION_PLANS[input.subscription.planCode].userLimit;
  return input.currentUserCount >= limit
    ? { allowed: false, reason: "user_limit_reached", limit }
    : { allowed: true };
}

export function subscriptionAiDraftDecide(input: {
  subscription: Subscription | null;
  draftsInContractPeriod: number;
}): SubscriptionLimitDecision {
  if (input.subscription === null) return { allowed: true };
  const plan = SUBSCRIPTION_PLANS[input.subscription.planCode];
  return input.draftsInContractPeriod >= plan.monthlyAiDraftLimit
    ? {
        allowed: false,
        reason: "ai_draft_limit_reached",
        limit: plan.monthlyAiDraftLimit,
        resetsAt: input.subscription.currentPeriodEndAt,
      }
    : { allowed: true };
}
