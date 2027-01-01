import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StripeRequestError } from "./stripeClient";
import { StripePaymentGateway } from "./stripePaymentGateway";

type ReceivedRequest = {
  method: string;
  path: string;
  authorization: string | undefined;
  stripeVersion: string | undefined;
  idempotencyKey: string | undefined;
  contentType: string | undefined;
  body: string;
};

const received: ReceivedRequest[] = [];
let server: Server;
let baseUrl = "";

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const body = await readBody(request);
    const path = request.url?.split("?")[0] ?? "";
    received.push({
      method: request.method ?? "",
      path,
      authorization: request.headers.authorization,
      stripeVersion: request.headers["stripe-version"],
      idempotencyKey: request.headers["idempotency-key"],
      contentType: request.headers["content-type"],
      body,
    });
    response.setHeader("content-type", "application/json");
    if (path === "/v1/customers/search") {
      response.end(JSON.stringify({ data: [] }));
      return;
    }
    if (path === "/v1/customers") {
      response.end(JSON.stringify({ id: "cus_integration" }));
      return;
    }
    if (path === "/v1/checkout/sessions") {
      response.end(
        JSON.stringify({ url: "https://checkout.stripe.test/integration" }),
      );
      return;
    }
    response.statusCode = 400;
    response.end(
      JSON.stringify({ error: { code: "resource_missing", message: "x" } }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
});

describe("StripePaymentGateway over a local HTTP server", () => {
  it("sends the checkout request with the expected method, path, headers and form body", async () => {
    received.length = 0;
    const gateway = new StripePaymentGateway({
      secretKey: "integration-fake-key",
      webhookSecret: "whsec_integration",
      priceIds: {
        small: "price_small",
        middle: "price_middle",
        large: "price_large",
      },
      taxRateId: "txr_integration",
      apiBaseUrl: baseUrl,
      requestTimeoutMs: 5000,
      maxRetries: 0,
    });
    const result = await gateway.createCardCheckoutSession({
      tenantId: "tenant-1",
      planCode: "large",
      returnUrls: {
        successUrl: "https://app.example.test/ok",
        cancelUrl: "https://app.example.test/ng",
      },
    });
    expect(result).toEqual({
      url: "https://checkout.stripe.test/integration",
    });

    const checkout = received.find(
      (request) => request.path === "/v1/checkout/sessions",
    );
    expect(checkout?.method).toBe("POST");
    expect(checkout?.authorization).toBe("Bearer integration-fake-key");
    expect(checkout?.stripeVersion).toBe("2026-12-16.endive");
    expect(checkout?.idempotencyKey).toBe("checkout-session:tenant-1:large");
    expect(checkout?.contentType).toBe("application/x-www-form-urlencoded");
    const form = new URLSearchParams(checkout?.body ?? "");
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("customer")).toBe("cus_integration");
    expect(form.get("line_items[0][price]")).toBe("price_large");
    expect(form.get("line_items[0][tax_rates][0]")).toBe("txr_integration");
    expect(form.get("locale")).toBe("ja");
  });

  it("maps a Stripe error response to StripeRequestError with its error code", async () => {
    const gateway = new StripePaymentGateway({
      secretKey: "integration-fake-key",
      webhookSecret: "whsec_integration",
      priceIds: {
        small: "price_small",
        middle: "price_middle",
        large: "price_large",
      },
      taxRateId: "txr_integration",
      apiBaseUrl: `${baseUrl}/unknown-base`,
      requestTimeoutMs: 5000,
      maxRetries: 0,
    });
    const error = await gateway
      .createCustomerPortalSession({
        tenantId: "tenant-1",
        returnUrl: "https://app.example.test/billing",
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StripeRequestError);
    expect((error as StripeRequestError).httpStatus).toBe(400);
    expect((error as StripeRequestError).stripeErrorCode).toBe(
      "resource_missing",
    );
  });
});
