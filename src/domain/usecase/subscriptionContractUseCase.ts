import { type Actor, actorRequireOwner } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import type {
  Subscription,
  SubscriptionStatus,
} from "@/domain/entity/subscription";
import { subscriptionTenantDataDeletionDueAt } from "@/domain/entity/subscription";
import { subscriptionAccessDecide } from "@/domain/entity/subscriptionAccess";
import {
  type SubscriptionLimitDecision,
  subscriptionAiDraftDecide,
  subscriptionUserAdditionDecide,
} from "@/domain/entity/subscriptionLimit";
import {
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanCode,
  subscriptionPlanTaxExcludedPriceJpy,
} from "@/domain/entity/subscriptionPlan";
import { subscriptionPlanDisplayName } from "@/domain/entity/subscriptionPlanDisplay";
import type { SubscriptionBillingDependencies } from "./subscriptionBillingDependencies";

export type TenantUsageGateDecision =
  | SubscriptionLimitDecision
  | { allowed: false; reason: "contract_required" | "subscription_inactive" };

export type SubscriptionCurrentPlan = {
  code: SubscriptionPlanCode;
  displayName: string;
  taxIncludedPriceJpy: number;
  taxExcludedPriceJpy: number;
  userLimit: number;
  monthlyAiDraftLimit: number;
};

export type SubscriptionCurrentContract =
  | { kind: "no_contract" }
  | {
      kind: "contract";
      status: SubscriptionStatus;
      plan: SubscriptionCurrentPlan;
      currentUserCount: number;
      aiDraftsUsedInContractPeriod: number;
      currentPeriodStartAt: string | null;
      currentPeriodEndAt: string | null;
      contractEndedAt: string | null;
      dataDeletedAt: string | null;
      dataDeletionDueAt: string | null;
    };

function planDetails(code: SubscriptionPlanCode): SubscriptionCurrentPlan {
  const plan = SUBSCRIPTION_PLANS[code];
  return {
    code,
    displayName: subscriptionPlanDisplayName(code),
    taxIncludedPriceJpy: plan.taxIncludedPriceJpy,
    taxExcludedPriceJpy: subscriptionPlanTaxExcludedPriceJpy(plan),
    userLimit: plan.userLimit,
    monthlyAiDraftLimit: plan.monthlyAiDraftLimit,
  };
}

export async function subscriptionCurrentContractGet(
  dependencies: SubscriptionBillingDependencies,
  actor: Actor,
): Promise<SubscriptionCurrentContract> {
  const tenantActor = actorRequireOwner(actor);
  const subscription = await dependencies.subscriptions.findByTenantId(
    tenantActor.tenantId,
  );
  if (subscription === null) return { kind: "no_contract" };
  const currentUserCount = await dependencies.tenantUsage.countUsers(
    tenantActor.tenantId,
  );
  const aiDraftsUsedInContractPeriod = await aiDraftsInContractPeriod(
    dependencies,
    subscription,
  );
  return {
    kind: "contract",
    status: subscription.status,
    plan: planDetails(subscription.planCode),
    currentUserCount,
    aiDraftsUsedInContractPeriod,
    currentPeriodStartAt: subscription.currentPeriodStartAt,
    currentPeriodEndAt: subscription.currentPeriodEndAt,
    contractEndedAt: subscription.contractEndedAt,
    dataDeletedAt: subscription.dataDeletedAt,
    dataDeletionDueAt: subscriptionTenantDataDeletionDueAt(subscription),
  };
}

async function aiDraftsInContractPeriod(
  dependencies: SubscriptionBillingDependencies,
  subscription: Subscription,
): Promise<number> {
  if (subscription.currentPeriodStartAt === null) return 0;
  return dependencies.tenantUsage.countAiDraftsSince(
    subscription.tenantId,
    subscription.currentPeriodStartAt,
  );
}

function tenantUseGateDecide(
  subscription: Subscription,
  now: Date,
): TenantUsageGateDecision | null {
  const access = subscriptionAccessDecide({
    subscription,
    isOwner: true,
    action: "use",
    now,
  });
  return access.allowed
    ? null
    : { allowed: false, reason: "subscription_inactive" };
}

export async function subscriptionUserAdditionCheck(
  dependencies: SubscriptionBillingDependencies,
  tenantId: string,
  addingUserCount: number,
): Promise<TenantUsageGateDecision> {
  if (!Number.isInteger(addingUserCount) || addingUserCount < 1)
    throw new DomainError("invalid", "追加する利用者数は 1 以上の整数です");
  const subscription =
    await dependencies.subscriptions.findByTenantId(tenantId);
  if (subscription === null)
    return { allowed: false, reason: "contract_required" };
  const refusal = tenantUseGateDecide(subscription, dependencies.now());
  if (refusal !== null) return refusal;
  const currentUserCount = await dependencies.tenantUsage.countUsers(tenantId);
  return subscriptionUserAdditionDecide({
    subscription,
    currentUserCount,
    addingUserCount,
  });
}

export async function subscriptionAiDraftStartCheck(
  dependencies: SubscriptionBillingDependencies,
  tenantId: string,
): Promise<TenantUsageGateDecision> {
  const subscription =
    await dependencies.subscriptions.findByTenantId(tenantId);
  if (subscription === null)
    return { allowed: false, reason: "contract_required" };
  const refusal = tenantUseGateDecide(subscription, dependencies.now());
  if (refusal !== null) return refusal;
  const draftsInContractPeriod = await aiDraftsInContractPeriod(
    dependencies,
    subscription,
  );
  return subscriptionAiDraftDecide({ subscription, draftsInContractPeriod });
}
