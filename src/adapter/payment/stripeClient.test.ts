import { describe, expect, it } from "vitest";
import {
  isRetryableStripeStatus,
  STRIPE_API_VERSION,
  StripeClient,
  StripeRequestError,
} from "./stripeClient";

type RecordedCall = {
  url: string;
  method: string;
  headers: Headers;
  body: string;
};

function scriptedFetch(responses: (() => Response)[]): {
  fetch: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  let index = 0;
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? init.body : "",
    });
    const next = responses[index];
    index++;
    if (next === undefined) throw new Error("unexpected extra request");
    return next();
  };
  return { fetch: fetchFn as typeof fetch, calls };
}

function jsonResponse(status: number, body: unknown): () => Response {
  return () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
}

function clientWith(fetch: typeof fetch, sleeps: number[] = []): StripeClient {
  return new StripeClient({
    secretKey: "sk_test_secret",
    apiBaseUrl: "https://stripe.test",
    requestTimeoutMs: 1000,
    maxRetries: 2,
    fetch,
    sleep: async (milliseconds) => {
      sleeps.push(milliseconds);
    },
  });
}

describe("StripeClient", () => {
  it("sends the secret key, the pinned API version, the form body and the idempotency key on POST", async () => {
    const stub = scriptedFetch([jsonResponse(200, { id: "cus_1" })]);
    const result = await clientWith(stub.fetch).request<{ id: string }>({
      operation: "create customer",
      method: "POST",
      path: "/v1/customers",
      params: { metadata: { tenant_id: "tenant-1" } },
      idempotencyKey: "customer:tenant-1",
    });
    expect(result).toEqual({ id: "cus_1" });
    const [call] = stub.calls;
    expect(call?.url).toBe("https://stripe.test/v1/customers");
    expect(call?.method).toBe("POST");
    expect(call?.headers.get("Authorization")).toBe("Bearer sk_test_secret");
    expect(call?.headers.get("Stripe-Version")).toBe(STRIPE_API_VERSION);
    expect(call?.headers.get("Idempotency-Key")).toBe("customer:tenant-1");
    expect(call?.headers.get("Content-Type")).toBe(
      "application/x-www-form-urlencoded",
    );
    expect(call?.body).toBe("metadata%5Btenant_id%5D=tenant-1");
  });

  it("puts GET parameters in the query string and sends no body", async () => {
    const stub = scriptedFetch([jsonResponse(200, { data: [] })]);
    await clientWith(stub.fetch).request({
      operation: "search customers",
      method: "GET",
      path: "/v1/customers/search",
      params: { query: 'metadata["tenant_id"]:"tenant-1"' },
    });
    expect(stub.calls[0]?.url).toBe(
      "https://stripe.test/v1/customers/search?query=metadata%5B%22tenant_id%22%5D%3A%22tenant-1%22",
    );
    expect(stub.calls[0]?.body).toBe("");
  });

  it.each([
    [409, true],
    [429, true],
    [500, true],
    [503, true],
    [400, false],
    [401, false],
    [404, false],
  ])("treats HTTP %i as retryable: %s", (status, retryable) => {
    expect(isRetryableStripeStatus(status)).toBe(retryable);
  });

  it("retries a retryable status with backoff and returns the later success", async () => {
    const sleeps: number[] = [];
    const stub = scriptedFetch([
      jsonResponse(429, { error: { code: "rate_limit" } }),
      jsonResponse(500, { error: {} }),
      jsonResponse(200, { url: "https://checkout.stripe.test/s" }),
    ]);
    const result = await clientWith(stub.fetch, sleeps).request<{
      url: string;
    }>({
      operation: "create checkout session",
      method: "POST",
      path: "/v1/checkout/sessions",
      idempotencyKey: "checkout-session:tenant-1:small",
    });
    expect(result.url).toBe("https://checkout.stripe.test/s");
    expect(stub.calls).toHaveLength(3);
    expect(sleeps).toEqual([500, 1000]);
  });

  it("does not retry a non-retryable client error and reports its Stripe error code", async () => {
    const sleeps: number[] = [];
    const stub = scriptedFetch([
      jsonResponse(400, {
        error: { code: "resource_missing", message: "secret detail" },
      }),
    ]);
    const error = await clientWith(stub.fetch, sleeps)
      .request({
        operation: "create customer portal session",
        method: "POST",
        path: "/v1/billing_portal/sessions",
        idempotencyKey: "portal-session:cus_1",
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StripeRequestError);
    expect(stub.calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    expect((error as StripeRequestError).httpStatus).toBe(400);
    expect((error as StripeRequestError).stripeErrorCode).toBe(
      "resource_missing",
    );
    expect((error as Error).message).toBe(
      "Stripe create customer portal session failed: HTTP 400, code resource_missing",
    );
  });

  it("drops an error code that is not a plain lowercase identifier", async () => {
    const stub = scriptedFetch([
      jsonResponse(402, { error: { code: "Card Declined!" } }),
    ]);
    const error = await clientWith(stub.fetch)
      .request({
        operation: "create checkout session",
        method: "POST",
        path: "/v1/checkout/sessions",
        idempotencyKey: "checkout-session:tenant-1:small",
      })
      .catch((caught: unknown) => caught);
    expect((error as StripeRequestError).stripeErrorCode).toBeNull();
  });

  it("retries network failures and reports them without a status", async () => {
    const sleeps: number[] = [];
    const networkFailure = (): Response => {
      throw new TypeError("fetch failed");
    };
    const stub = scriptedFetch([
      networkFailure,
      networkFailure,
      networkFailure,
    ]);
    const error = await clientWith(stub.fetch, sleeps)
      .request({
        operation: "search customers",
        method: "GET",
        path: "/v1/customers/search",
      })
      .catch((caught: unknown) => caught);
    expect(stub.calls).toHaveLength(3);
    expect(sleeps).toEqual([500, 1000]);
    expect((error as StripeRequestError).httpStatus).toBeNull();
    expect((error as Error).message).toBe(
      "Stripe search customers failed: no response (network error or timeout)",
    );
  });

  it("refuses a POST without an idempotency key before sending anything", async () => {
    const stub = scriptedFetch([]);
    await expect(
      clientWith(stub.fetch).request({
        operation: "create customer",
        method: "POST",
        path: "/v1/customers",
      }),
    ).rejects.toThrow(
      "Stripe create customer POST requires an idempotency key",
    );
    expect(stub.calls).toHaveLength(0);
  });
});
