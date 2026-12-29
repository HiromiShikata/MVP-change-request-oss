import { describe, expect, it } from "vitest";

import {
  SUBSCRIPTION_PLAN_CODES,
  type SubscriptionPlanCode,
} from "@/domain/entity/subscriptionPlan";
import { subscriptionPlanDisplayName } from "@/domain/entity/subscriptionPlanDisplay";

describe("subscription plan display name", () => {
  it.each([
    ["small", "小規模"],
    ["middle", "標準"],
    ["large", "大規模"],
  ] as const satisfies readonly [SubscriptionPlanCode, string][])(
    "names %s as %s",
    (code, expected) => {
      expect(subscriptionPlanDisplayName(code)).toBe(expected);
    },
  );

  it("names every plan code", () => {
    for (const code of SUBSCRIPTION_PLAN_CODES) {
      expect(subscriptionPlanDisplayName(code)).not.toBe("");
    }
  });
});
