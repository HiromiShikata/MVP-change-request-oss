import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { StripePaymentGateway } from "./stripePaymentGateway";

type RecordedCall = {
  url: URL;
  method: string;
  headers: Headers;
  form: URLSearchParams;
};

type Route = (call: RecordedCall) => unknown;

function fakeStripe(route: Route): {
  fetch: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    const call: RecordedCall = {
      url: new URL(String(input)),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      form: new URLSearchParams(
        typeof init?.body === "string" ? init.body : "",
      ),
    };
    calls.push(call);
    return new Response(JSON.stringify(route(call)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetch: fetchFn as typeof fetch, calls };
}

const webhookSecret = "whsec_test_secret";
const nowMilliseconds = Date.parse("2026-01-02T00:00:00Z");
const nowSeconds = nowMilliseconds / 1000;

function gatewayWith(fetch: typeof fetch): StripePaymentGateway {
  return new StripePaymentGateway({
    secretKey: "sk_test_secret",
    webhookSecret,
    priceIds: {
      small: "price_small",
      middle: "price_middle",
      large: "price_large",
    },
    taxRateId: "txr_inclusive_10",
    apiBaseUrl: "https://stripe.test",
    requestTimeoutMs: 1000,
    maxRetries: 0,
    fetch,
    sleep: async () => {},
    now: () => nowMilliseconds,
  });
}

const returnUrls = {
  successUrl: "https://app.example.test/billing/success",
  cancelUrl: "https://app.example.test/billing/cancel",
};

function signedRequest(event: unknown): { payload: string; signature: string } {
  const payload = JSON.stringify(event);
  const mac = createHmac("sha256", webhookSecret)
    .update(`${nowSeconds}.${payload}`)
    .digest("hex");
  return { payload, signature: `t=${nowSeconds},v1=${mac}` };
}

const paidInvoiceEvent = {
  id: "evt_paid_1",
  type: "invoice.paid",
  created: 1767139200,
  data: {
    object: {
      parent: {
        subscription_details: { metadata: { tenant_id: "tenant-1" } },
      },
      lines: {
        data: [
          {
            amount: 88000,
            period: { start: 1767139200, end: 1769817600 },
            pricing: { price_details: { price: "price_middle" } },
            parent: { subscription_item_details: { proration: false } },
          },
        ],
      },
    },
  },
};

describe("StripePaymentGateway.createCardCheckoutSession", () => {
  it("creates the customer, then a card subscription Checkout Session with the criteria parameters", async () => {
    const stub = fakeStripe((call) => {
      if (call.url.pathname === "/v1/customers/search") return { data: [] };
      if (call.url.pathname === "/v1/customers") return { id: "cus_new" };
      return { url: "https://checkout.stripe.test/session" };
    });
    const result = await gatewayWith(stub.fetch).createCardCheckoutSession({
      tenantId: "tenant-1",
      planCode: "middle",
      returnUrls,
    });
    expect(result).toEqual({ url: "https://checkout.stripe.test/session" });

    const checkout = stub.calls.find(
      (call) => call.url.pathname === "/v1/checkout/sessions",
    );
    expect(checkout?.method).toBe("POST");
    expect(checkout?.headers.get("Authorization")).toBe(
      "Bearer sk_test_secret",
    );
    expect(checkout?.headers.get("Idempotency-Key")).toBe(
      "checkout-session:tenant-1:middle",
    );
    const form = checkout?.form;
    expect(form?.get("mode")).toBe("subscription");
    expect(form?.get("customer")).toBe("cus_new");
    expect(form?.get("payment_method_types[0]")).toBe("card");
    expect(form?.get("locale")).toBe("ja");
    expect(form?.get("line_items[0][price]")).toBe("price_middle");
    expect(form?.get("line_items[0][quantity]")).toBe("1");
    expect(form?.get("line_items[0][tax_rates][0]")).toBe("txr_inclusive_10");
    expect(form?.get("success_url")).toBe(returnUrls.successUrl);
    expect(form?.get("cancel_url")).toBe(returnUrls.cancelUrl);
    expect(form?.get("subscription_data[metadata][tenant_id]")).toBe(
      "tenant-1",
    );
  });

  it("reuses the customer already recorded for the tenant and creates none", async () => {
    const stub = fakeStripe((call) => {
      if (call.url.pathname === "/v1/customers/search")
        return { data: [{ id: "cus_existing" }] };
      return { url: "https://checkout.stripe.test/session" };
    });
    await gatewayWith(stub.fetch).createCardCheckoutSession({
      tenantId: "tenant-1",
      planCode: "small",
      returnUrls,
    });
    expect(
      stub.calls.some((call) => call.url.pathname === "/v1/customers"),
    ).toBe(false);
    const checkout = stub.calls.find(
      (call) => call.url.pathname === "/v1/checkout/sessions",
    );
    expect(checkout?.form.get("customer")).toBe("cus_existing");
    expect(checkout?.form.get("line_items[0][price]")).toBe("price_small");
  });

  it("fails when Stripe returns a session without a URL", async () => {
    const stub = fakeStripe((call) => {
      if (call.url.pathname === "/v1/customers/search")
        return { data: [{ id: "cus_existing" }] };
      return { url: null };
    });
    await expect(
      gatewayWith(stub.fetch).createCardCheckoutSession({
        tenantId: "tenant-1",
        planCode: "small",
        returnUrls,
      }),
    ).rejects.toThrow("Stripe create checkout session returned no URL");
  });

  it("fails when more than one customer is recorded for the tenant", async () => {
    const stub = fakeStripe(() => ({
      data: [{ id: "cus_a" }, { id: "cus_b" }],
    }));
    await expect(
      gatewayWith(stub.fetch).createCardCheckoutSession({
        tenantId: "tenant-1",
        planCode: "small",
        returnUrls,
      }),
    ).rejects.toThrow(
      "Stripe customer search failed: more than one customer is recorded for the tenant",
    );
  });

  it("rejects a tenant identifier with characters outside the accepted format before calling Stripe", async () => {
    const stub = fakeStripe(() => ({}));
    await expect(
      gatewayWith(stub.fetch).createCardCheckoutSession({
        tenantId: "tenant 1; drop",
        planCode: "small",
        returnUrls,
      }),
    ).rejects.toThrow("tenantId has an unsupported format");
    expect(stub.calls).toHaveLength(0);
  });
});

describe("StripePaymentGateway.createCustomerPortalSession", () => {
  it("creates a portal session for the tenant's customer with the return URL", async () => {
    const stub = fakeStripe((call) => {
      if (call.url.pathname === "/v1/customers/search")
        return { data: [{ id: "cus_existing" }] };
      return { url: "https://billing.stripe.test/session" };
    });
    const result = await gatewayWith(stub.fetch).createCustomerPortalSession({
      tenantId: "tenant-1",
      returnUrl: "https://app.example.test/billing",
    });
    expect(result).toEqual({ url: "https://billing.stripe.test/session" });
    const portal = stub.calls.find(
      (call) => call.url.pathname === "/v1/billing_portal/sessions",
    );
    expect(portal?.form.get("customer")).toBe("cus_existing");
    expect(portal?.form.get("return_url")).toBe(
      "https://app.example.test/billing",
    );
    expect(portal?.headers.get("Idempotency-Key")).toMatch(
      /^portal-session:cus_existing:\d+:https:\/\/app\.example\.test\/billing$/,
    );
  });

  it("fails before creating a session when no customer is recorded for the tenant", async () => {
    const stub = fakeStripe(() => ({ data: [] }));
    await expect(
      gatewayWith(stub.fetch).createCustomerPortalSession({
        tenantId: "tenant-1",
        returnUrl: "https://app.example.test/billing",
      }),
    ).rejects.toThrow(
      "Stripe customer portal failed: no customer is recorded for the tenant",
    );
    expect(
      stub.calls.some(
        (call) => call.url.pathname === "/v1/billing_portal/sessions",
      ),
    ).toBe(false);
  });
});

describe("StripePaymentGateway.parseVerifiedNotification", () => {
  it.each([
    [
      "a payment succeeded notification for a plan price",
      paidInvoiceEvent,
      {
        outcome: "verified",
        notification: {
          notificationId: "evt_paid_1",
          occurredAt: "2025-12-31T00:00:00.000Z",
          tenantId: "tenant-1",
          kind: "payment_succeeded",
          planCode: "middle",
          paidPeriodStartAt: "2025-12-31T00:00:00.000Z",
          paidPeriodEndAt: "2026-01-31T00:00:00.000Z",
        },
      },
    ],
    [
      "a payment failed notification for a plan price",
      {
        id: "evt_failed_1",
        type: "invoice.payment_failed",
        created: 1767139200,
        data: {
          object: {
            parent: {
              subscription_details: { metadata: { tenant_id: "tenant-1" } },
            },
            lines: {
              data: [
                {
                  amount: 88000,
                  period: { start: 1767139200, end: 1769817600 },
                  pricing: { price_details: { price: "price_large" } },
                },
              ],
            },
          },
        },
      },
      {
        outcome: "verified",
        notification: {
          notificationId: "evt_failed_1",
          occurredAt: "2025-12-31T00:00:00.000Z",
          tenantId: "tenant-1",
          kind: "payment_failed",
        },
      },
    ],
    [
      "a cancellation reserved at the period end for a plan price",
      {
        id: "evt_cancel_1",
        type: "customer.subscription.updated",
        created: 1767139200,
        data: {
          object: {
            cancel_at_period_end: true,
            metadata: { tenant_id: "tenant-1" },
            items: { data: [{ price: { id: "price_small" } }] },
          },
        },
      },
      {
        outcome: "verified",
        notification: {
          notificationId: "evt_cancel_1",
          occurredAt: "2025-12-31T00:00:00.000Z",
          tenantId: "tenant-1",
          kind: "cancellation_reserved",
        },
      },
    ],
    [
      "an unrelated event type",
      {
        id: "evt_other",
        type: "customer.created",
        created: 1767139200,
        data: { object: {} },
      },
      { outcome: "not_relevant" },
    ],
    [
      "a subscription update that does not cancel at period end",
      {
        id: "evt_update",
        type: "customer.subscription.updated",
        created: 1767139200,
        data: {
          object: {
            cancel_at_period_end: false,
            metadata: { tenant_id: "tenant-1" },
            items: { data: [{ price: { id: "price_small" } }] },
          },
        },
      },
      { outcome: "not_relevant" },
    ],
    [
      "an invoice without the tenant metadata",
      {
        id: "evt_no_tenant",
        type: "invoice.paid",
        created: 1767139200,
        data: {
          object: {
            lines: {
              data: [
                {
                  amount: 88000,
                  period: { start: 1767139200, end: 1769817600 },
                  pricing: { price_details: { price: "price_middle" } },
                },
              ],
            },
          },
        },
      },
      { outcome: "not_relevant" },
    ],
  ])("returns the expected outcome for %s", async (_name, event, expected) => {
    const stub = fakeStripe(() => ({}));
    const { payload, signature } = signedRequest(event);
    await expect(
      gatewayWith(stub.fetch).parseVerifiedNotification({ payload, signature }),
    ).resolves.toEqual(expected);
  });

  it("returns the same verified notification when Stripe delivers the event again", async () => {
    const stub = fakeStripe(() => ({}));
    const gateway = gatewayWith(stub.fetch);
    const { payload, signature } = signedRequest(paidInvoiceEvent);
    const first = await gateway.parseVerifiedNotification({
      payload,
      signature,
    });
    const second = await gateway.parseVerifiedNotification({
      payload,
      signature,
    });
    expect(second).toEqual(first);
    expect(first.outcome).toBe("verified");
  });

  it("returns signature_invalid when the signature was made with another secret", async () => {
    const stub = fakeStripe(() => ({}));
    const payload = JSON.stringify(paidInvoiceEvent);
    const mac = createHmac("sha256", "whsec_other")
      .update(`${nowSeconds}.${payload}`)
      .digest("hex");
    await expect(
      gatewayWith(stub.fetch).parseVerifiedNotification({
        payload,
        signature: `t=${nowSeconds},v1=${mac}`,
      }),
    ).resolves.toEqual({ outcome: "signature_invalid" });
  });

  it("throws when a correctly signed payload is not a Stripe event", async () => {
    const stub = fakeStripe(() => ({}));
    const payload = "not json";
    const mac = createHmac("sha256", webhookSecret)
      .update(`${nowSeconds}.${payload}`)
      .digest("hex");
    await expect(
      gatewayWith(stub.fetch).parseVerifiedNotification({
        payload,
        signature: `t=${nowSeconds},v1=${mac}`,
      }),
    ).rejects.toThrow("Verified Stripe event payload is not valid JSON");
  });
});
