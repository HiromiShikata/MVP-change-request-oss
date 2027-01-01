import type { Subscription } from "../../../domain/entity/subscription";
import type { SubscriptionRepository } from "../../../domain/usecase/adapter-interface/repository/subscriptionRepository";

type SubscriptionRow = {
  tenant_id: string;
  plan_code: Subscription["planCode"];
  status: Subscription["status"];
  current_period_start_at: string | null;
  current_period_end_at: string | null;
  contract_ended_at: string | null;
  data_deleted_at: string | null;
  notification_ids_at_last_occurred_at: string;
  last_notification_occurred_at: string | null;
  version: number;
};

function toSubscription(row: SubscriptionRow): Subscription {
  return {
    tenantId: row.tenant_id,
    planCode: row.plan_code,
    status: row.status,
    currentPeriodStartAt: row.current_period_start_at,
    currentPeriodEndAt: row.current_period_end_at,
    contractEndedAt: row.contract_ended_at,
    dataDeletedAt: row.data_deleted_at,
    notificationIdsAtLastOccurredAt: JSON.parse(
      row.notification_ids_at_last_occurred_at,
    ),
    lastNotificationOccurredAt: row.last_notification_occurred_at,
    version: row.version,
  };
}

export class D1SubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly database: D1Database) {}

  async findByTenantId(tenantId: string): Promise<Subscription | null> {
    const row = await this.database
      .prepare("SELECT * FROM subscriptions WHERE tenant_id = ?")
      .bind(tenantId)
      .first<SubscriptionRow>();
    return row ? toSubscription(row) : null;
  }

  async listByStatus(status: Subscription["status"]): Promise<Subscription[]> {
    const rows = await this.database
      .prepare(
        "SELECT * FROM subscriptions WHERE status = ? ORDER BY tenant_id ASC",
      )
      .bind(status)
      .all<SubscriptionRow>();
    return rows.results.map(toSubscription);
  }

  async create(subscription: Subscription): Promise<boolean> {
    const result = await this.database
      .prepare(
        "INSERT INTO subscriptions (tenant_id, plan_code, status, current_period_start_at, current_period_end_at, contract_ended_at, data_deleted_at, notification_ids_at_last_occurred_at, last_notification_occurred_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(tenant_id) DO NOTHING",
      )
      .bind(
        subscription.tenantId,
        subscription.planCode,
        subscription.status,
        subscription.currentPeriodStartAt,
        subscription.currentPeriodEndAt,
        subscription.contractEndedAt,
        subscription.dataDeletedAt,
        JSON.stringify(subscription.notificationIdsAtLastOccurredAt),
        subscription.lastNotificationOccurredAt,
        subscription.version,
      )
      .run();
    return result.meta.changes === 1;
  }

  async replaceIfVersion(
    subscription: Subscription,
    expectedVersion: number,
  ): Promise<boolean> {
    const result = await this.database
      .prepare(
        "UPDATE subscriptions SET plan_code = ?, status = ?, current_period_start_at = ?, current_period_end_at = ?, contract_ended_at = ?, data_deleted_at = ?, notification_ids_at_last_occurred_at = ?, last_notification_occurred_at = ?, version = ? WHERE tenant_id = ? AND version = ?",
      )
      .bind(
        subscription.planCode,
        subscription.status,
        subscription.currentPeriodStartAt,
        subscription.currentPeriodEndAt,
        subscription.contractEndedAt,
        subscription.dataDeletedAt,
        JSON.stringify(subscription.notificationIdsAtLastOccurredAt),
        subscription.lastNotificationOccurredAt,
        subscription.version,
        subscription.tenantId,
        expectedVersion,
      )
      .run();
    return result.meta.changes === 1;
  }
}
