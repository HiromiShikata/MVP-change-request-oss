import { describe, expect, it } from "vitest";
import type { Subscription } from "@/domain/entity/subscription";
import {
  subscriptionAiDraftDecide,
  subscriptionUserAdditionDecide,
} from "@/domain/entity/subscriptionLimit";

const subscription: Subscription = {
  tenantId: "tenant-1",
  planCode: "small",
  status: "active",
  currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
  currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
  contractEndedAt: null,
  dataDeletedAt: null,
  notificationIdsAtLastOccurredAt: [],
  lastNotificationOccurredAt: null,
  version: 0,
};

describe("subscription limits", () => {
  it.each([
    [4, true],
    [5, false],
  ] as const)("decides user addition at count %s", (count, allowed) => {
    expect(
      subscriptionUserAdditionDecide({ subscription, currentUserCount: count })
        .allowed,
    ).toBe(allowed);
  });

  it.each([
    [99, true],
    [100, false],
  ] as const)("decides AI drafting at count %s", (count, allowed) => {
    const result = subscriptionAiDraftDecide({
      subscription,
      draftsInContractPeriod: count,
    });
    expect(result.allowed).toBe(allowed);
    if (!allowed)
      expect(result).toEqual({
        allowed: false,
        reason: "ai_draft_limit_reached",
        limit: 100,
        resetsAt: "2026-11-30T00:00:00.000Z",
      });
  });

  it("allows both limits when the tenant has no subscription", () => {
    expect(
      subscriptionUserAdditionDecide({
        subscription: null,
        currentUserCount: 999,
      }).allowed,
    ).toBe(true);
    expect(
      subscriptionAiDraftDecide({
        subscription: null,
        draftsInContractPeriod: 999,
      }).allowed,
    ).toBe(true);
  });
});

describe("subscription user addition with several users", () => {
  const activeSmall: Subscription = {
    tenantId: "tenant-1",
    planCode: "small",
    status: "active",
    currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
    currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
    contractEndedAt: null,
    dataDeletedAt: null,
    notificationIdsAtLastOccurredAt: [],
    lastNotificationOccurredAt: null,
    version: 0,
  };
  it.each([
    [4, 1, true],
    [4, 2, false],
    [3, 2, true],
    [0, 5, true],
    [0, 6, false],
  ])(
    "with %i current users adding %i is allowed %s",
    (currentUserCount, addingUserCount, allowed) => {
      expect(
        subscriptionUserAdditionDecide({
          subscription: activeSmall,
          currentUserCount,
          addingUserCount,
        }).allowed,
      ).toBe(allowed);
    },
  );
});
