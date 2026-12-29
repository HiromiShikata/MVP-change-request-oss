import type { SubscriptionNotification } from "@/domain/entity/subscriptionNotification";
import type { SubscriptionPlanCode } from "@/domain/entity/subscriptionPlan";

export type PaymentSessionUrl = { url: string };

export type CheckoutReturnUrls = {
  successUrl: string;
  cancelUrl: string;
};

export type PaymentNotificationParseResult =
  | { outcome: "verified"; notification: SubscriptionNotification }
  | { outcome: "signature_invalid" }
  | { outcome: "not_relevant" };

export interface PaymentGateway {
  createCardCheckoutSession(request: {
    tenantId: string;
    planCode: SubscriptionPlanCode;
    returnUrls: CheckoutReturnUrls;
  }): Promise<PaymentSessionUrl>;
  createCustomerPortalSession(request: {
    tenantId: string;
    returnUrl: string;
  }): Promise<PaymentSessionUrl>;
  parseVerifiedNotification(request: {
    payload: string;
    signature: string;
  }): Promise<PaymentNotificationParseResult>;
}
