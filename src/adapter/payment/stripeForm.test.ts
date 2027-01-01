import { describe, expect, it } from "vitest";
import { encodeStripeForm } from "./stripeForm";

describe("encodeStripeForm", () => {
  it.each([
    [
      "flat values",
      { mode: "subscription", quantity: 1, enabled: true },
      "mode=subscription&quantity=1&enabled=true",
    ],
    [
      "nested objects as bracketed keys",
      { metadata: { tenant_id: "tenant-1" } },
      "metadata%5Btenant_id%5D=tenant-1",
    ],
    [
      "array items as indexed keys",
      {
        payment_method_types: ["card"],
        line_items: [{ price: "price_1", quantity: 1 }],
      },
      "payment_method_types%5B0%5D=card&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1",
    ],
    [
      "undefined values are omitted",
      { absent: undefined, present: "value" },
      "present=value",
    ],
  ])("encodes %s", (_name, params, expected) => {
    expect(encodeStripeForm(params).toString()).toBe(expected);
  });
});
