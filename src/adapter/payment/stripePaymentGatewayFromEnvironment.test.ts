import { describe, expect, it } from "vitest";
import { StripePaymentGateway } from "./stripePaymentGateway";
import { createStripePaymentGatewayFromEnvironment } from "./stripePaymentGatewayFromEnvironment";

const completeEnvironment = {
  STRIPE_SECRET_KEY: "sk_test_value_secret",
  STRIPE_WEBHOOK_SECRET: "whsec_value_secret",
  STRIPE_PRICE_ID_SMALL: "price_small_value",
  STRIPE_PRICE_ID_MIDDLE: "price_middle_value",
  STRIPE_PRICE_ID_LARGE: "price_large_value",
  STRIPE_TAX_RATE_ID: "txr_value",
};

describe("createStripePaymentGatewayFromEnvironment", () => {
  it("returns a gateway when every required variable is set", () => {
    expect(
      createStripePaymentGatewayFromEnvironment(completeEnvironment),
    ).toBeInstanceOf(StripePaymentGateway);
  });

  it.each([
    "STRIPE_SECRET_KEY",
    "STRIPE_WEBHOOK_SECRET",
    "STRIPE_PRICE_ID_SMALL",
    "STRIPE_PRICE_ID_MIDDLE",
    "STRIPE_PRICE_ID_LARGE",
    "STRIPE_TAX_RATE_ID",
  ])(
    "fails with an error naming %s when it is missing, without any value",
    (name) => {
      const environment: Record<string, string | undefined> = {
        ...completeEnvironment,
        [name]: undefined,
      };
      expect(() =>
        createStripePaymentGatewayFromEnvironment(environment),
      ).toThrow(`Missing required environment variable ${name}`);
    },
  );

  it("treats an empty variable as missing and names it", () => {
    expect(() =>
      createStripePaymentGatewayFromEnvironment({
        ...completeEnvironment,
        STRIPE_TAX_RATE_ID: "",
      }),
    ).toThrow("Missing required environment variable STRIPE_TAX_RATE_ID");
  });

  it("names a price variable whose value has the wrong format and does not echo the value", () => {
    let message = "";
    try {
      createStripePaymentGatewayFromEnvironment({
        ...completeEnvironment,
        STRIPE_PRICE_ID_LARGE: "not-a-price-value-xyz",
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("STRIPE_PRICE_ID_LARGE");
    expect(message).not.toContain("not-a-price-value-xyz");
  });

  it("names the tax rate variable when its value is not a tax rate identifier", () => {
    let message = "";
    try {
      createStripePaymentGatewayFromEnvironment({
        ...completeEnvironment,
        STRIPE_TAX_RATE_ID: "price_wrong_kind_value",
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("STRIPE_TAX_RATE_ID");
    expect(message).not.toContain("price_wrong_kind_value");
  });
});
