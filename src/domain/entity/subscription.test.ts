import { describe, expect, it } from "vitest";

import {
  type Subscription,
  subscriptionNotificationAccept,
  subscriptionNotificationChangedOutcome,
  subscriptionNotificationRejectedOutcome,
  subscriptionSettleEnding,
  subscriptionTenantDataDeletionDueAt,
} from "@/domain/entity/subscription";

const baseSubscription = (status: Subscription["status"]): Subscription => ({
  tenantId: "tenant-1",
  planCode: "small",
  status,
  currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
  currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
  contractEndedAt: null,
  dataDeletedAt: null,
  notificationIdsAtLastOccurredAt: [],
  lastNotificationOccurredAt: null,
  version: 0,
});

describe("subscription", () => {
  it.each([
    ["awaiting_first_payment", "payment_succeeded", "active"],
    ["active", "payment_succeeded", "active"],
    ["suspended", "payment_succeeded", "active"],
    ["cancellation_reserved", "payment_succeeded", "cancellation_reserved"],
    ["ended", "payment_succeeded", "ended"],
    ["active", "payment_failed", "suspended"],
    ["awaiting_first_payment", "payment_failed", "awaiting_first_payment"],
    ["suspended", "payment_failed", "suspended"],
    ["cancellation_reserved", "payment_failed", "cancellation_reserved"],
    ["ended", "payment_failed", "ended"],
    ["active", "cancellation_reserved", "cancellation_reserved"],
    ["suspended", "cancellation_reserved", "ended"],
    [
      "awaiting_first_payment",
      "cancellation_reserved",
      "awaiting_first_payment",
    ],
    ["cancellation_reserved", "cancellation_reserved", "cancellation_reserved"],
    ["ended", "cancellation_reserved", "ended"],
  ] as const)("applies %s plus %s as %s", (status, kind, expectedStatus) => {
    const notification = {
      notificationId: "notification-1",
      occurredAt: "2026-11-01T01:00:00.000Z",
      tenantId: "tenant-1",
      kind,
      ...(kind === "payment_succeeded"
        ? {
            planCode: "small",
            paidPeriodStartAt: "2026-12-01T00:00:00.000Z",
            paidPeriodEndAt: "2026-12-31T00:00:00.000Z",
          }
        : {}),
    };
    const result = subscriptionNotificationAccept(
      baseSubscription(status),
      notification,
    );
    expect(result.accepted).toBe(true);
    expect(result.subscription.status).toBe(expectedStatus);
    expect(result.subscription.notificationIdsAtLastOccurredAt).toEqual([
      "notification-1",
    ]);
    if (
      kind === "payment_succeeded" &&
      ["awaiting_first_payment", "active", "suspended"].includes(status)
    ) {
      expect(result.subscription.currentPeriodStartAt).toBe(
        "2026-12-01T00:00:00.000Z",
      );
      expect(result.subscription.currentPeriodEndAt).toBe(
        "2026-12-31T00:00:00.000Z",
      );
    }
    if (status === "suspended" && kind === "cancellation_reserved") {
      expect(result.subscription.contractEndedAt).toBe(
        "2026-11-30T00:00:00.000Z",
      );
    }
  });

  it("ignores a duplicate notification without changing the subscription", () => {
    const subscription = {
      ...baseSubscription("active"),
      notificationIdsAtLastOccurredAt: ["notification-1"],
      lastNotificationOccurredAt: "2026-11-02T00:00:00.000Z",
    };
    const notification = {
      notificationId: "notification-1",
      occurredAt: "2026-11-02T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_failed" as const,
    };
    expect(subscriptionNotificationAccept(subscription, notification)).toEqual({
      subscription,
      accepted: false,
    });
  });

  it("ignores an older out-of-order notification without changing the subscription", () => {
    const subscription = {
      ...baseSubscription("active"),
      notificationIdsAtLastOccurredAt: ["notification-2"],
      lastNotificationOccurredAt: "2026-11-02T00:00:00.000Z",
    };
    const notification = {
      notificationId: "notification-1",
      occurredAt: "2026-11-01T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_failed" as const,
    };
    expect(subscriptionNotificationAccept(subscription, notification)).toEqual({
      subscription,
      accepted: false,
    });
  });

  it("rejects a same-timestamp replay without changing the subscription", () => {
    const subscription = {
      ...baseSubscription("active"),
      notificationIdsAtLastOccurredAt: ["notification-a"],
      lastNotificationOccurredAt: "2026-11-01T00:00:00.000Z",
    };
    const notification = {
      notificationId: "notification-a",
      occurredAt: "2026-11-01T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_succeeded" as const,
      paidPeriodStartAt: "2026-12-01T00:00:00.000Z",
      paidPeriodEndAt: "2026-12-31T00:00:00.000Z",
    };

    expect(subscriptionNotificationAccept(subscription, notification)).toEqual({
      subscription,
      accepted: false,
    });
  });

  it("accepts a new notification at the same timestamp and appends its id", () => {
    const subscription = {
      ...baseSubscription("active"),
      notificationIdsAtLastOccurredAt: ["notification-a"],
      lastNotificationOccurredAt: "2026-11-01T00:00:00.000Z",
    };
    const notification = {
      notificationId: "notification-b",
      occurredAt: "2026-11-01T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_failed" as const,
    };

    const result = subscriptionNotificationAccept(subscription, notification);

    expect(result.accepted).toBe(true);
    expect(result.subscription.status).toBe("suspended");
    expect(result.subscription.notificationIdsAtLastOccurredAt).toEqual([
      "notification-a",
      "notification-b",
    ]);
  });

  it("resets notification ids when a later notification occurs", () => {
    const subscription = {
      ...baseSubscription("active"),
      notificationIdsAtLastOccurredAt: ["notification-a", "notification-b"],
      lastNotificationOccurredAt: "2026-11-01T00:00:00.000Z",
    };
    const notification = {
      notificationId: "notification-c",
      occurredAt: "2026-11-02T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_failed" as const,
    };

    const result = subscriptionNotificationAccept(subscription, notification);

    expect(result.accepted).toBe(true);
    expect(result.subscription.notificationIdsAtLastOccurredAt).toEqual([
      "notification-c",
    ]);
  });

  it("activates with the plan the payment was for, not the plan saved at checkout", () => {
    const subscription = {
      ...baseSubscription("awaiting_first_payment"),
      planCode: "large" as const,
    };
    const notification = {
      notificationId: "notification-1",
      occurredAt: "2026-11-01T01:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_succeeded" as const,
      planCode: "small" as const,
      paidPeriodStartAt: "2026-12-01T00:00:00.000Z",
      paidPeriodEndAt: "2026-12-31T00:00:00.000Z",
    };

    const result = subscriptionNotificationAccept(subscription, notification);

    expect(result.subscription.planCode).toBe("small");
  });

  it.each([
    ["2026-11-29T23:59:59.999Z", "cancellation_reserved"],
    ["2026-11-30T00:00:00.000Z", "ended"],
    ["2026-12-01T00:00:00.000Z", "ended"],
  ] as const)("settles cancellation at %s", (now, expectedStatus) => {
    const subscription = { ...baseSubscription("cancellation_reserved") };
    expect(subscriptionSettleEnding(subscription, new Date(now)).status).toBe(
      expectedStatus,
    );
  });

  it.each([
    ["2026-11-30T00:00:00.000Z", "2027-02-28T00:00:00.000Z"],
    ["2027-08-31T00:00:00.000Z", "2027-11-29T00:00:00.000Z"],
  ] as const)(
    "sets the deletion due date from contract end %s",
    (endedAt, dueAt) => {
      expect(
        subscriptionTenantDataDeletionDueAt({
          ...baseSubscription("ended"),
          contractEndedAt: endedAt,
        }),
      ).toBe(dueAt);
    },
  );
});

describe("subscription notification outcome", () => {
  const endedSubscription: Subscription = {
    ...baseSubscription("ended"),
    currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
    currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
    contractEndedAt: "2026-11-30T00:00:00.000Z",
  };

  it.each([
    [
      "a period that starts after the contract ended",
      "2026-12-01T00:00:00.000Z",
      "2026-12-31T00:00:00.000Z",
    ],
    [
      "a period that starts before the contract ended",
      "2026-11-01T00:00:00.000Z",
      "2026-11-30T00:00:00.000Z",
    ],
  ] as const)(
    "keeps an ended contract ended when a payment succeeds for %s",
    (_label, paidPeriodStartAt, paidPeriodEndAt) => {
      const result = subscriptionNotificationAccept(endedSubscription, {
        notificationId: "notification-after-end",
        occurredAt: "2027-01-02T00:00:00.000Z",
        tenantId: "tenant-1",
        kind: "payment_succeeded",
        planCode: "middle",
        paidPeriodStartAt,
        paidPeriodEndAt,
      });
      expect(result.accepted).toBe(true);
      expect(result.subscription).toEqual({
        ...endedSubscription,
        lastNotificationOccurredAt: "2027-01-02T00:00:00.000Z",
        notificationIdsAtLastOccurredAt: ["notification-after-end"],
      });
    },
  );

  it("reports a repeated notification as already received and an older one as not relevant", () => {
    const subscription = {
      ...baseSubscription("active"),
      notificationIdsAtLastOccurredAt: ["notification-1"],
      lastNotificationOccurredAt: "2026-11-02T00:00:00.000Z",
    };
    expect(
      subscriptionNotificationRejectedOutcome(subscription, {
        notificationId: "notification-1",
        occurredAt: "2026-11-02T00:00:00.000Z",
        tenantId: "tenant-1",
        kind: "payment_failed",
      }),
    ).toBe("already_received");
    expect(
      subscriptionNotificationRejectedOutcome(subscription, {
        notificationId: "notification-0",
        occurredAt: "2026-11-01T00:00:00.000Z",
        tenantId: "tenant-1",
        kind: "payment_failed",
      }),
    ).toBe("not_relevant");
  });

  it.each([
    ["active", "active", "not_relevant"],
    ["active", "suspended", "applied"],
    ["ended", "ended", "not_relevant"],
  ] as const)(
    "reports a change from %s to %s as %s",
    (beforeStatus, afterStatus, expected) => {
      expect(
        subscriptionNotificationChangedOutcome(baseSubscription(beforeStatus), {
          ...baseSubscription(beforeStatus),
          status: afterStatus,
        }),
      ).toBe(expected);
    },
  );
});
