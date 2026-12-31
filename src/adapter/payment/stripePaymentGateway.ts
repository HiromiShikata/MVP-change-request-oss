import type { SubscriptionNotification } from "@/domain/entity/subscriptionNotification";
import type { SubscriptionPlanCode } from "@/domain/entity/subscriptionPlan";
import type {
  CheckoutReturnUrls,
  PaymentGateway,
  PaymentNotificationParseResult,
  PaymentSessionUrl,
} from "@/domain/usecase/adapter-interface/paymentGateway";
import {
  STRIPE_DEFAULT_API_BASE_URL,
  StripeClient,
  type StripeClientConfig,
} from "./stripeClient";
import {
  isValidStripeSignature,
  STRIPE_WEBHOOK_TOLERANCE_SECONDS,
} from "./stripeSignature";

export const STRIPE_TENANT_METADATA_KEY = "tenant_id";

export type StripePaymentGatewayConfig = {
  secretKey: string;
  webhookSecret: string;
  priceIds: Readonly<Record<SubscriptionPlanCode, string>>;
  taxRateId: string;
  apiBaseUrl?: string;
  requestTimeoutMs?: number;
  maxRetries?: number;
  fetch?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
};

type StripeInvoiceLine = {
  amount: number;
  period: { start: number; end: number };
  pricing?: { price_details?: { price?: string } | null } | null;
  parent?: {
    subscription_item_details?: { proration?: boolean } | null;
  } | null;
};

type StripeInvoice = {
  parent?: {
    subscription_details?: { metadata?: Record<string, string> | null } | null;
  } | null;
  lines: { data: StripeInvoiceLine[] };
};

type StripeEvent = {
  id: string;
  type: string;
  created: number;
  data: { object: unknown };
};

const IDENTIFIER_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const PRICE_ID_PATTERN = /^price_[A-Za-z0-9_]{1,128}$/;
const TAX_RATE_ID_PATTERN = /^txr_[A-Za-z0-9_]{1,128}$/;

export class StripePaymentGateway implements PaymentGateway {
  private readonly client: StripeClient;
  private readonly now: () => number;

  constructor(private readonly config: StripePaymentGatewayConfig) {
    validateConfig(config);
    const clientConfig: StripeClientConfig = {
      secretKey: config.secretKey,
      apiBaseUrl: config.apiBaseUrl ?? STRIPE_DEFAULT_API_BASE_URL,
      requestTimeoutMs: config.requestTimeoutMs ?? 10_000,
      maxRetries: config.maxRetries ?? 2,
      fetch: config.fetch ?? ((input, init) => globalThis.fetch(input, init)),
      sleep:
        config.sleep ??
        ((milliseconds) =>
          new Promise((resolve) => setTimeout(resolve, milliseconds))),
    };
    this.client = new StripeClient(clientConfig);
    this.now = config.now ?? (() => Date.now());
  }

  async createCardCheckoutSession(request: {
    tenantId: string;
    planCode: SubscriptionPlanCode;
    returnUrls: CheckoutReturnUrls;
  }): Promise<PaymentSessionUrl> {
    const tenantId = safeIdentifier(request.tenantId, "tenantId");
    const customerId = await this.findOrCreateCustomer(tenantId);
    const session = await this.client.request<{ url: string | null }>({
      operation: "create checkout session",
      method: "POST",
      path: "/v1/checkout/sessions",
      params: {
        mode: "subscription",
        customer: customerId,
        payment_method_types: ["card"],
        locale: "ja",
        line_items: [
          {
            price: this.priceIdFor(request.planCode),
            quantity: 1,
            tax_rates: [this.config.taxRateId],
          },
        ],
        success_url: request.returnUrls.successUrl,
        cancel_url: request.returnUrls.cancelUrl,
        metadata: this.metadataFor(tenantId),
        subscription_data: { metadata: this.metadataFor(tenantId) },
      },
      idempotencyKey: `checkout-session:${tenantId}:${request.planCode}`,
    });
    return { url: requireUrl(session.url, "create checkout session") };
  }

  async createCustomerPortalSession(request: {
    tenantId: string;
    returnUrl: string;
  }): Promise<PaymentSessionUrl> {
    const tenantId = safeIdentifier(request.tenantId, "tenantId");
    const customerId = await this.findCustomerId(tenantId);
    if (customerId === null)
      throw new Error(
        "Stripe customer portal failed: no customer is recorded for the tenant",
      );
    const session = await this.client.request<{ url: string | null }>({
      operation: "create customer portal session",
      method: "POST",
      path: "/v1/billing_portal/sessions",
      params: {
        customer: customerId,
        return_url: request.returnUrl,
      },
      idempotencyKey: `portal-session:${customerId}:${Math.floor(this.now() / 60_000)}:${request.returnUrl}`,
    });
    return { url: requireUrl(session.url, "create customer portal session") };
  }

  async parseVerifiedNotification(request: {
    payload: string;
    signature: string;
  }): Promise<PaymentNotificationParseResult> {
    const valid = await isValidStripeSignature({
      payload: request.payload,
      signatureHeader: request.signature,
      secret: this.config.webhookSecret,
      nowSeconds: Math.floor(this.now() / 1000),
      toleranceSeconds: STRIPE_WEBHOOK_TOLERANCE_SECONDS,
    });
    if (!valid) return { outcome: "signature_invalid" };
    const notification = this.notificationFor(
      parseStripeEvent(request.payload),
    );
    if (notification === null) return { outcome: "not_relevant" };
    return { outcome: "verified", notification };
  }

  private notificationFor(event: StripeEvent): SubscriptionNotification | null {
    const occurredAt = isoFromSeconds(event.created);
    if (event.type === "invoice.paid") {
      const invoice = event.data.object as StripeInvoice;
      const tenantId = this.tenantFor(
        invoice.parent?.subscription_details?.metadata,
      );
      const line = this.chosenPaidLine(invoice);
      if (tenantId === null || line === null) return null;
      return {
        notificationId: event.id,
        occurredAt,
        tenantId,
        kind: "payment_succeeded",
        planCode: line.planCode,
        paidPeriodStartAt: isoFromSeconds(line.period.start),
        paidPeriodEndAt: isoFromSeconds(line.period.end),
      };
    }
    if (event.type === "invoice.payment_failed") {
      const invoice = event.data.object as StripeInvoice;
      const tenantId = this.tenantFor(
        invoice.parent?.subscription_details?.metadata,
      );
      if (tenantId === null || this.relevantLines(invoice).length === 0)
        return null;
      return {
        notificationId: event.id,
        occurredAt,
        tenantId,
        kind: "payment_failed",
      };
    }
    if (event.type === "customer.subscription.updated") {
      const subscription = event.data.object as {
        cancel_at_period_end: boolean;
        metadata?: Record<string, string> | null;
        items: { data: { price: { id: string } }[] };
      };
      if (subscription.cancel_at_period_end !== true) return null;
      const tenantId = this.tenantFor(subscription.metadata);
      const relevant = subscription.items.data.some(
        (item) => this.planCodeFor(item.price.id) !== null,
      );
      if (tenantId === null || !relevant) return null;
      return {
        notificationId: event.id,
        occurredAt,
        tenantId,
        kind: "cancellation_reserved",
      };
    }
    return null;
  }

  private relevantLines(invoice: StripeInvoice): {
    line: StripeInvoiceLine;
    planCode: SubscriptionPlanCode;
  }[] {
    const relevant: {
      line: StripeInvoiceLine;
      planCode: SubscriptionPlanCode;
    }[] = [];
    for (const line of invoice.lines.data) {
      const planCode = this.planCodeFor(
        line.pricing?.price_details?.price ?? "",
      );
      if (planCode !== null) relevant.push({ line, planCode });
    }
    return relevant;
  }

  private chosenPaidLine(invoice: StripeInvoice): {
    planCode: SubscriptionPlanCode;
    period: { start: number; end: number };
  } | null {
    const candidates = this.relevantLines(invoice);
    const charged = candidates.filter((candidate) => candidate.line.amount > 0);
    const chosen =
      charged.find(
        (candidate) =>
          candidate.line.parent?.subscription_item_details?.proration !== true,
      ) ??
      charged[0] ??
      candidates[0];
    if (chosen === undefined) return null;
    return { planCode: chosen.planCode, period: chosen.line.period };
  }

  private tenantFor(
    metadata: Record<string, string> | null | undefined,
  ): string | null {
    if (metadata === null || metadata === undefined) return null;
    const tenantId = metadata[STRIPE_TENANT_METADATA_KEY];
    return tenantId === undefined || tenantId.length === 0 ? null : tenantId;
  }

  private planCodeFor(priceId: string): SubscriptionPlanCode | null {
    for (const [planCode, configuredPriceId] of Object.entries(
      this.config.priceIds,
    )) {
      if (configuredPriceId === priceId)
        return planCode as SubscriptionPlanCode;
    }
    return null;
  }

  private priceIdFor(planCode: SubscriptionPlanCode): string {
    return this.config.priceIds[planCode];
  }

  private metadataFor(tenantId: string): { tenant_id: string } {
    return { [STRIPE_TENANT_METADATA_KEY]: tenantId };
  }

  private async findOrCreateCustomer(tenantId: string): Promise<string> {
    const existing = await this.findCustomerId(tenantId);
    if (existing !== null) return existing;
    const created = await this.client.request<{ id: string }>({
      operation: "create customer",
      method: "POST",
      path: "/v1/customers",
      params: { metadata: this.metadataFor(tenantId) },
      idempotencyKey: `customer:${tenantId}`,
    });
    return created.id;
  }

  private async findCustomerId(tenantId: string): Promise<string | null> {
    const found = await this.client.request<{ data: { id: string }[] }>({
      operation: "search customers",
      method: "GET",
      path: "/v1/customers/search",
      params: { query: this.tenantQuery(tenantId) },
    });
    if (found.data.length > 1)
      throw new Error(
        "Stripe customer search failed: more than one customer is recorded for the tenant",
      );
    return found.data[0]?.id ?? null;
  }

  private tenantQuery(tenantId: string): string {
    return `metadata["${STRIPE_TENANT_METADATA_KEY}"]:"${tenantId}"`;
  }
}

function validateConfig(config: StripePaymentGatewayConfig): void {
  if (config.secretKey.length === 0)
    throw new Error("Stripe secret key is empty");
  if (config.webhookSecret.length === 0)
    throw new Error("Stripe webhook secret is empty");
  if (!TAX_RATE_ID_PATTERN.test(config.taxRateId))
    throw new Error("Stripe tax rate id has an unsupported format");
  const priceIds = Object.values(config.priceIds);
  for (const priceId of priceIds) {
    if (!PRICE_ID_PATTERN.test(priceId))
      throw new Error("Stripe price id has an unsupported format");
  }
  if (new Set(priceIds).size !== priceIds.length)
    throw new Error("Stripe price ids must be distinct for each plan");
  if (config.apiBaseUrl !== undefined) new URL(config.apiBaseUrl);
}

function safeIdentifier(value: string, name: string): string {
  if (!IDENTIFIER_PATTERN.test(value))
    throw new Error(`${name} has an unsupported format`);
  return value;
}

function requireUrl(url: string | null | undefined, operation: string): string {
  if (typeof url !== "string" || url.length === 0)
    throw new Error(`Stripe ${operation} returned no URL`);
  return url;
}

function isoFromSeconds(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function parseStripeEvent(payload: string): StripeEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new Error("Verified Stripe event payload is not valid JSON");
  }
  const event = parsed as Partial<StripeEvent>;
  if (
    typeof event.id !== "string" ||
    typeof event.type !== "string" ||
    typeof event.created !== "number" ||
    typeof event.data !== "object" ||
    event.data === null
  )
    throw new Error("Verified Stripe event payload has an unexpected shape");
  return event as StripeEvent;
}
