import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  isValidStripeSignature,
  STRIPE_WEBHOOK_TOLERANCE_SECONDS,
} from "./stripeSignature";

const secret = "whsec_test_secret";
const payload = '{"id":"evt_1","type":"invoice.paid"}';
const timestampSeconds = 1767139200;

function sign(signedPayload: string, key: string, timestamp: number): string {
  return createHmac("sha256", key)
    .update(`${timestamp}.${signedPayload}`)
    .digest("hex");
}

describe("isValidStripeSignature", () => {
  it.each([
    [
      "a signature made with the webhook secret over timestamp and payload",
      `t=${timestampSeconds},v1=${sign(payload, secret, timestampSeconds)}`,
      payload,
      timestampSeconds,
      true,
    ],
    [
      "a signature made with another secret",
      `t=${timestampSeconds},v1=${sign(payload, "whsec_other", timestampSeconds)}`,
      payload,
      timestampSeconds,
      false,
    ],
    [
      "a payload that was changed after signing",
      `t=${timestampSeconds},v1=${sign(payload, secret, timestampSeconds)}`,
      '{"id":"evt_1","type":"invoice.payment_failed"}',
      timestampSeconds,
      false,
    ],
    [
      "a timestamp older than the tolerance",
      `t=${timestampSeconds},v1=${sign(payload, secret, timestampSeconds)}`,
      payload,
      timestampSeconds + STRIPE_WEBHOOK_TOLERANCE_SECONDS + 1,
      false,
    ],
    [
      "a timestamp newer than the tolerance",
      `t=${timestampSeconds},v1=${sign(payload, secret, timestampSeconds)}`,
      payload,
      timestampSeconds - STRIPE_WEBHOOK_TOLERANCE_SECONDS - 1,
      false,
    ],
    [
      "a header with no timestamp",
      `v1=${sign(payload, secret, timestampSeconds)}`,
      payload,
      timestampSeconds,
      false,
    ],
    [
      "a header with no v1 signature",
      `t=${timestampSeconds}`,
      payload,
      timestampSeconds,
      false,
    ],
    [
      "a header with an extra scheme and one matching v1 signature",
      `t=${timestampSeconds},v0=abc,v1=${sign("other", "whsec_other", timestampSeconds)},v1=${sign(payload, secret, timestampSeconds)}`,
      payload,
      timestampSeconds,
      true,
    ],
  ])(
    "returns the expected result for %s",
    async (_name, signatureHeader, signedPayload, nowSeconds, expected) => {
      await expect(
        isValidStripeSignature({
          payload: signedPayload,
          signatureHeader,
          secret,
          nowSeconds,
          toleranceSeconds: STRIPE_WEBHOOK_TOLERANCE_SECONDS,
        }),
      ).resolves.toBe(expected);
    },
  );
});
