import type { SubscriptionNotification } from "@/domain/entity/subscriptionNotification";
import type { SubscriptionPlanCode } from "@/domain/entity/subscriptionPlan";

export type PaymentSessionUrl = { url: string };

export interface PaymentGateway {
  createCardCheckoutSession(request: {
    tenantId: string;
    planCode: SubscriptionPlanCode;
  }): Promise<PaymentSessionUrl>;
  createCustomerPortalSession(tenantId: string): Promise<PaymentSessionUrl>;
  parseVerifiedNotification(request: {
    payload: string;
    signature: string;
  }): Promise<SubscriptionNotification | null>;
}
