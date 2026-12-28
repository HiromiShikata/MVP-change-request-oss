import type { SubscriptionPlanCode } from "./subscriptionPlan";

export type SubscriptionNotification =
  | {
      notificationId: string;
      occurredAt: string;
      tenantId: string;
      kind: "payment_succeeded";
      planCode: SubscriptionPlanCode;
      paidPeriodStartAt: string;
      paidPeriodEndAt: string;
    }
  | {
      notificationId: string;
      occurredAt: string;
      tenantId: string;
      kind: "payment_failed";
    }
  | {
      notificationId: string;
      occurredAt: string;
      tenantId: string;
      kind: "cancellation_reserved";
    };
