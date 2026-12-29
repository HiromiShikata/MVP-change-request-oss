import { type Actor, actorRequireOwner } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import {
  subscriptionNotificationAccept,
  subscriptionNotificationChangedOutcome,
  subscriptionNotificationRejectedOutcome,
  subscriptionSettleEnding,
  subscriptionTenantDataDeletionDueAt,
} from "@/domain/entity/subscription";
import { subscriptionAccessDecide } from "@/domain/entity/subscriptionAccess";
import type { SubscriptionPlanCode } from "@/domain/entity/subscriptionPlan";
import { subscriptionReturnUrlsBuild } from "@/domain/entity/subscriptionReturnUrls";
import type { PaymentSessionUrl } from "./adapter-interface/paymentGateway";
import type { TenantDataExportFile } from "./adapter-interface/tenantDataExporter";
import type { SubscriptionBillingDependencies } from "./subscriptionBillingDependencies";
import type { SubscriptionDependencies } from "./subscriptionDependencies";

export type SubscriptionNotificationOutcome =
  "applied" | "already_received" | "not_relevant" | "signature_invalid";

const SUBSCRIPTION_WRITE_ATTEMPTS = 3;

function subscriptionConflictError(): DomainError {
  return new DomainError(
    "conflict",
    "サブスクリプションが同時に更新されました",
  );
}

export class TenantDataDeletionFailedError extends Error {
  constructor(
    readonly failures: { tenantId: string; message: string }[],
    readonly deletedTenantIds: string[],
  ) {
    super("テナントデータの削除に失敗しました");
  }
}

export async function subscriptionCheckoutStart(
  dependencies: SubscriptionBillingDependencies,
  actor: Actor,
  planCode: SubscriptionPlanCode,
): Promise<PaymentSessionUrl> {
  const tenantActor = actorRequireOwner(actor);
  const existing = await dependencies.subscriptions.findByTenantId(
    tenantActor.tenantId,
  );
  if (existing !== null && existing.status !== "awaiting_first_payment") {
    throw new DomainError("conflict", "契約済みのサブスクリプションがあります");
  }
  const session = await dependencies.paymentGateway.createCardCheckoutSession({
    tenantId: tenantActor.tenantId,
    planCode,
    returnUrls: subscriptionCheckoutReturnUrls(dependencies.publicOrigin),
  });
  if (existing === null) {
    const created = await dependencies.subscriptions.create({
      tenantId: tenantActor.tenantId,
      planCode,
      status: "awaiting_first_payment",
      currentPeriodStartAt: null,
      currentPeriodEndAt: null,
      contractEndedAt: null,
      dataDeletedAt: null,
      notificationIdsAtLastOccurredAt: [],
      lastNotificationOccurredAt: null,
      version: 0,
    });
    if (!created) throw subscriptionConflictError();
  } else if (existing.planCode !== planCode) {
    const replaced = await dependencies.subscriptions.replaceIfVersion(
      { ...existing, planCode, version: existing.version + 1 },
      existing.version,
    );
    if (!replaced) throw subscriptionConflictError();
  }
  return session;
}

export async function subscriptionBillingPortalOpen(
  dependencies: SubscriptionBillingDependencies,
  actor: Actor,
): Promise<PaymentSessionUrl> {
  const tenantActor = actorRequireOwner(actor);
  const subscription = await dependencies.subscriptions.findByTenantId(
    tenantActor.tenantId,
  );
  if (subscription === null)
    throw new DomainError("not_found", "サブスクリプションがありません");
  const access = subscriptionAccessDecide({
    subscription,
    isOwner: true,
    action: "manage_billing",
    now: dependencies.now(),
  });
  if (!access.allowed)
    throw new DomainError("forbidden", "請求情報にアクセスできません");
  return dependencies.paymentGateway.createCustomerPortalSession({
    tenantId: tenantActor.tenantId,
    returnUrl: subscriptionReturnUrlsBuild(dependencies.publicOrigin)
      .billingPortalReturnUrl,
  });
}

export function subscriptionCheckoutReturnUrls(publicOrigin: string) {
  const urls = subscriptionReturnUrlsBuild(publicOrigin);
  return {
    successUrl: urls.checkoutSuccessUrl,
    cancelUrl: urls.checkoutCancelUrl,
  };
}

export async function subscriptionNotificationApply(
  dependencies: SubscriptionDependencies,
  request: { payload: string; signature: string },
): Promise<{ outcome: SubscriptionNotificationOutcome }> {
  const parsed =
    await dependencies.paymentGateway.parseVerifiedNotification(request);
  if (parsed.outcome === "signature_invalid")
    return { outcome: "signature_invalid" };
  if (parsed.outcome === "not_relevant") return { outcome: "not_relevant" };
  const notification = parsed.notification;
  for (let attempt = 1; attempt <= SUBSCRIPTION_WRITE_ATTEMPTS; attempt++) {
    const subscription = await dependencies.subscriptions.findByTenantId(
      notification.tenantId,
    );
    if (subscription === null)
      throw new DomainError("not_found", "サブスクリプションがありません");
    const result = subscriptionNotificationAccept(subscription, notification);
    if (!result.accepted)
      return {
        outcome: subscriptionNotificationRejectedOutcome(
          subscription,
          notification,
        ),
      };
    const outcome = subscriptionNotificationChangedOutcome(
      subscription,
      result.subscription,
    );
    const saved = await dependencies.subscriptions.replaceIfVersion(
      { ...result.subscription, version: subscription.version + 1 },
      subscription.version,
    );
    if (saved) return { outcome };
  }
  throw subscriptionConflictError();
}

export async function subscriptionEndingsSettle(
  dependencies: SubscriptionDependencies,
): Promise<{ endedTenantIds: string[]; conflictedTenantIds: string[] }> {
  const subscriptions = await dependencies.subscriptions.listByStatus(
    "cancellation_reserved",
  );
  const endedTenantIds: string[] = [];
  const conflictedTenantIds: string[] = [];
  for (const subscription of subscriptions) {
    const settled = subscriptionSettleEnding(subscription, dependencies.now());
    if (settled.status !== "ended") continue;
    const saved = await dependencies.subscriptions.replaceIfVersion(
      { ...settled, version: subscription.version + 1 },
      subscription.version,
    );
    if (saved) endedTenantIds.push(settled.tenantId);
    else conflictedTenantIds.push(settled.tenantId);
  }
  return { endedTenantIds, conflictedTenantIds };
}

export async function tenantDataDeletionRun(
  dependencies: SubscriptionDependencies,
): Promise<{ deletedTenantIds: string[] }> {
  const now = dependencies.now();
  const nowTime = now.getTime();
  const deletionTimestamp = now.toISOString();
  const ended = await dependencies.subscriptions.listByStatus("ended");
  const deletedTenantIds: string[] = [];
  const failures: { tenantId: string; message: string }[] = [];
  for (const subscription of ended) {
    const dueAt = subscriptionTenantDataDeletionDueAt(subscription);
    if (
      subscription.dataDeletedAt !== null ||
      dueAt === null ||
      Date.parse(dueAt) > nowTime
    )
      continue;
    try {
      await dependencies.tenantDataDeleter.deleteAllTenantData(
        subscription.tenantId,
      );
      const marked = await dependencies.subscriptions.replaceIfVersion(
        {
          ...subscription,
          dataDeletedAt: deletionTimestamp,
          version: subscription.version + 1,
        },
        subscription.version,
      );
      if (!marked) throw subscriptionConflictError();
      deletedTenantIds.push(subscription.tenantId);
    } catch (error: unknown) {
      failures.push({
        tenantId: subscription.tenantId,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (failures.length > 0)
    throw new TenantDataDeletionFailedError(failures, deletedTenantIds);
  return { deletedTenantIds };
}

export async function tenantDataExportRun(
  dependencies: SubscriptionDependencies,
  actor: Actor,
): Promise<TenantDataExportFile> {
  const tenantActor = actorRequireOwner(actor);
  const subscription = await dependencies.subscriptions.findByTenantId(
    tenantActor.tenantId,
  );
  const access = subscriptionAccessDecide({
    subscription,
    isOwner: true,
    action: "export_data",
    now: dependencies.now(),
  });
  if (!access.allowed)
    throw new DomainError(
      "forbidden",
      "テナントデータをエクスポートできません",
    );
  return dependencies.tenantDataExporter.exportAllTenantData(
    tenantActor.tenantId,
  );
}
