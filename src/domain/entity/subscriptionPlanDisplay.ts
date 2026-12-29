import type { SubscriptionPlanCode } from "./subscriptionPlan";

export const SUBSCRIPTION_PLAN_DISPLAY_NAMES: Record<
  SubscriptionPlanCode,
  string
> = {
  small: "小規模",
  middle: "標準",
  large: "大規模",
};

export function subscriptionPlanDisplayName(
  code: SubscriptionPlanCode,
): string {
  return SUBSCRIPTION_PLAN_DISPLAY_NAMES[code];
}
