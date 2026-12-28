import type {
  Subscription,
  SubscriptionStatus,
} from "@/domain/entity/subscription";

export interface SubscriptionRepository {
  findByTenantId(tenantId: string): Promise<Subscription | null>;
  listByStatus(status: SubscriptionStatus): Promise<Subscription[]>;
  create(subscription: Subscription): Promise<boolean>;
  replaceIfVersion(
    subscription: Subscription,
    expectedVersion: number,
  ): Promise<boolean>;
}
