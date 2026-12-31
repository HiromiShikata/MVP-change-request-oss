import type { SubscriptionPlanCode } from "@/domain/entity/subscriptionPlan";
import {
  StripePaymentGateway,
  type StripePaymentGatewayConfig,
} from "./stripePaymentGateway";

export type StripeEnvironment = Readonly<Record<string, string | undefined>>;

export type StripePaymentGatewayOptions = Partial<
  Pick<
    StripePaymentGatewayConfig,
    "apiBaseUrl" | "requestTimeoutMs" | "maxRetries" | "fetch" | "sleep" | "now"
  >
>;

const PRICE_ID_VARIABLE_NAMES: Readonly<Record<SubscriptionPlanCode, string>> =
  {
    small: "STRIPE_PRICE_ID_SMALL",
    middle: "STRIPE_PRICE_ID_MIDDLE",
    large: "STRIPE_PRICE_ID_LARGE",
  };

const SECRET_KEY_VARIABLE_NAME = "STRIPE_SECRET_KEY";
const WEBHOOK_SECRET_VARIABLE_NAME = "STRIPE_WEBHOOK_SECRET";
const TAX_RATE_ID_VARIABLE_NAME = "STRIPE_TAX_RATE_ID";
const PRICE_ID_PATTERN = /^price_[A-Za-z0-9_]{1,128}$/;
const TAX_RATE_ID_PATTERN = /^txr_[A-Za-z0-9_]{1,128}$/;

export function createStripePaymentGatewayFromEnvironment(
  environment: StripeEnvironment,
  options: StripePaymentGatewayOptions = {},
): StripePaymentGateway {
  const priceIds = {
    small: requiredPriceId(environment, PRICE_ID_VARIABLE_NAMES.small),
    middle: requiredPriceId(environment, PRICE_ID_VARIABLE_NAMES.middle),
    large: requiredPriceId(environment, PRICE_ID_VARIABLE_NAMES.large),
  };
  const taxRateId = requiredValue(environment, TAX_RATE_ID_VARIABLE_NAME);
  if (!TAX_RATE_ID_PATTERN.test(taxRateId))
    throw new Error(
      `${TAX_RATE_ID_VARIABLE_NAME} does not have the format of a Stripe tax rate ID`,
    );
  return new StripePaymentGateway({
    ...options,
    secretKey: requiredValue(environment, SECRET_KEY_VARIABLE_NAME),
    webhookSecret: requiredValue(environment, WEBHOOK_SECRET_VARIABLE_NAME),
    priceIds,
    taxRateId,
  });
}

function requiredPriceId(environment: StripeEnvironment, name: string): string {
  const value = requiredValue(environment, name);
  if (!PRICE_ID_PATTERN.test(value))
    throw new Error(`${name} does not have the format of a Stripe price ID`);
  return value;
}

function requiredValue(environment: StripeEnvironment, name: string): string {
  const value = environment[name];
  if (value === undefined || value.length === 0)
    throw new Error(`Missing required environment variable ${name}`);
  return value;
}
