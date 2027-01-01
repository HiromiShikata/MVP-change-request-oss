import type { Subscription } from "./subscription";
import { subscriptionTenantDataDeletionDueAt } from "./subscription";

export const TENANT_ACTION_KINDS = [
  "use",
  "manage_billing",
  "export_data",
] as const;
export type TenantAction = (typeof TENANT_ACTION_KINDS)[number];
export type SubscriptionAccessDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        | "owner_only"
        | "contract_required"
        | "subscription_inactive"
        | "data_export_expired";
    };

export function subscriptionAccessDecide(input: {
  subscription: Subscription | null;
  isOwner: boolean;
  action: TenantAction;
  now: Date;
}): SubscriptionAccessDecision {
  if (
    (input.action === "manage_billing" || input.action === "export_data") &&
    !input.isOwner
  ) {
    return { allowed: false, reason: "owner_only" };
  }
  if (input.subscription === null) {
    return input.action === "use"
      ? { allowed: false, reason: "contract_required" }
      : { allowed: true };
  }
  if (input.subscription.status === "active") {
    return { allowed: true };
  }
  if (input.subscription.status === "cancellation_reserved") {
    const paidPeriodEndAt = input.subscription.currentPeriodEndAt;
    const usableInPaidPeriod =
      paidPeriodEndAt !== null &&
      input.now.getTime() < Date.parse(paidPeriodEndAt);
    return input.action !== "use" || usableInPaidPeriod
      ? { allowed: true }
      : { allowed: false, reason: "subscription_inactive" };
  }
  if (input.subscription.status === "awaiting_first_payment") {
    return input.action === "manage_billing"
      ? { allowed: true }
      : { allowed: false, reason: "subscription_inactive" };
  }
  if (input.subscription.status === "suspended") {
    return input.action === "use"
      ? { allowed: false, reason: "subscription_inactive" }
      : { allowed: true };
  }
  if (input.action === "use")
    return { allowed: false, reason: "subscription_inactive" };
  if (input.action === "manage_billing") return { allowed: true };
  const dueAt = subscriptionTenantDataDeletionDueAt(input.subscription);
  if (
    input.subscription.dataDeletedAt === null &&
    dueAt !== null &&
    input.now.getTime() < Date.parse(dueAt)
  ) {
    return { allowed: true };
  }
  return { allowed: false, reason: "data_export_expired" };
}
