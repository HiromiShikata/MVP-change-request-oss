import type { TenantRepository } from "./adapter-interface/repository/tenantRepository";
import type { TenantUsageReader } from "./adapter-interface/tenantUsageReader";
import type { SubscriptionDependencies } from "./subscriptionDependencies";

export type SubscriptionBillingDependencies = SubscriptionDependencies & {
  publicOrigin: string;
  tenantUsage: TenantUsageReader;
  tenants: TenantRepository;
};
