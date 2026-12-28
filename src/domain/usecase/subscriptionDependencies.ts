import type { PaymentGateway } from "./adapter-interface/paymentGateway";
import type { SubscriptionRepository } from "./adapter-interface/repository/subscriptionRepository";
import type { TenantDataDeleter } from "./adapter-interface/tenantDataDeleter";
import type { TenantDataExporter } from "./adapter-interface/tenantDataExporter";

export type SubscriptionDependencies = {
  subscriptions: SubscriptionRepository;
  paymentGateway: PaymentGateway;
  tenantDataExporter: TenantDataExporter;
  tenantDataDeleter: TenantDataDeleter;
  now: () => Date;
};
