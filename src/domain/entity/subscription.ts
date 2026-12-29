import type { SubscriptionNotification } from "./subscriptionNotification";
import type { SubscriptionPlanCode } from "./subscriptionPlan";

export const SUBSCRIPTION_STATUSES = [
  "awaiting_first_payment",
  "active",
  "suspended",
  "cancellation_reserved",
  "ended",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export type Subscription = {
  tenantId: string;
  planCode: SubscriptionPlanCode;
  status: SubscriptionStatus;
  currentPeriodStartAt: string | null;
  currentPeriodEndAt: string | null;
  contractEndedAt: string | null;
  dataDeletedAt: string | null;
  notificationIdsAtLastOccurredAt: string[];
  lastNotificationOccurredAt: string | null;
  version: number;
};

export const SUBSCRIPTION_DATA_RETENTION_DAYS = 90;
const MILLISECONDS_PER_DAY = 86_400_000;

export function subscriptionTenantDataDeletionDueAt(
  subscription: Subscription,
): string | null {
  if (subscription.contractEndedAt === null) return null;
  return new Date(
    Date.parse(subscription.contractEndedAt) +
      SUBSCRIPTION_DATA_RETENTION_DAYS * MILLISECONDS_PER_DAY,
  ).toISOString();
}

export function subscriptionNotificationAccept(
  subscription: Subscription,
  notification: SubscriptionNotification,
): { subscription: Subscription; accepted: boolean } {
  const notificationTime = Date.parse(notification.occurredAt);
  const lastTime =
    subscription.lastNotificationOccurredAt === null
      ? null
      : Date.parse(subscription.lastNotificationOccurredAt);
  if (lastTime !== null && notificationTime < lastTime) {
    return { subscription, accepted: false };
  }
  const sameTimestamp = lastTime !== null && notificationTime === lastTime;
  if (
    sameTimestamp &&
    subscription.notificationIdsAtLastOccurredAt.includes(
      notification.notificationId,
    )
  ) {
    return { subscription, accepted: false };
  }

  const acceptedSubscription: Subscription = {
    ...subscription,
    lastNotificationOccurredAt: notification.occurredAt,
    notificationIdsAtLastOccurredAt: sameTimestamp
      ? [
          ...subscription.notificationIdsAtLastOccurredAt,
          notification.notificationId,
        ]
      : [notification.notificationId],
  };
  if (notification.kind === "payment_succeeded") {
    if (
      ["awaiting_first_payment", "active", "suspended"].includes(
        subscription.status,
      )
    ) {
      return {
        subscription: {
          ...acceptedSubscription,
          planCode: notification.planCode,
          status: "active",
          currentPeriodStartAt: notification.paidPeriodStartAt,
          currentPeriodEndAt: notification.paidPeriodEndAt,
        },
        accepted: true,
      };
    }
    return { subscription: acceptedSubscription, accepted: true };
  }
  if (notification.kind === "payment_failed") {
    return {
      subscription: {
        ...acceptedSubscription,
        status:
          subscription.status === "active" ? "suspended" : subscription.status,
      },
      accepted: true,
    };
  }
  if (subscription.status === "active") {
    return {
      subscription: {
        ...acceptedSubscription,
        status: "cancellation_reserved",
      },
      accepted: true,
    };
  }
  if (subscription.status === "suspended") {
    return {
      subscription: {
        ...acceptedSubscription,
        status: "ended",
        contractEndedAt: subscription.currentPeriodEndAt,
      },
      accepted: true,
    };
  }
  return { subscription: acceptedSubscription, accepted: true };
}

export function subscriptionSettleEnding(
  subscription: Subscription,
  now: Date,
): Subscription {
  if (
    subscription.status === "cancellation_reserved" &&
    subscription.currentPeriodEndAt !== null &&
    now.getTime() >= Date.parse(subscription.currentPeriodEndAt)
  ) {
    return {
      ...subscription,
      status: "ended",
      contractEndedAt: subscription.currentPeriodEndAt,
    };
  }
  return subscription;
}

export function subscriptionNotificationRejectedOutcome(
  subscription: Subscription,
  notification: SubscriptionNotification,
): "already_received" | "not_relevant" {
  const sameTimestamp =
    subscription.lastNotificationOccurredAt !== null &&
    Date.parse(subscription.lastNotificationOccurredAt) ===
      Date.parse(notification.occurredAt);
  return sameTimestamp &&
    subscription.notificationIdsAtLastOccurredAt.includes(
      notification.notificationId,
    )
    ? "already_received"
    : "not_relevant";
}

export function subscriptionNotificationChangedOutcome(
  before: Subscription,
  after: Subscription,
): "applied" | "not_relevant" {
  const changed =
    before.status !== after.status ||
    before.planCode !== after.planCode ||
    before.currentPeriodStartAt !== after.currentPeriodStartAt ||
    before.currentPeriodEndAt !== after.currentPeriodEndAt ||
    before.contractEndedAt !== after.contractEndedAt;
  return changed ? "applied" : "not_relevant";
}
