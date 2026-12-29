import { describe, expect, it } from "vitest";

import { DomainError } from "@/domain/entity/domainError";
import { subscriptionReturnUrlsBuild } from "@/domain/entity/subscriptionReturnUrls";

describe("subscriptionReturnUrlsBuild", () => {
  it("builds the checkout and portal return URLs from the configured origin", () => {
    expect(subscriptionReturnUrlsBuild("https://app.example.com")).toEqual({
      checkoutSuccessUrl: "https://app.example.com/billing/checkout/return",
      checkoutCancelUrl: "https://app.example.com/billing",
      billingPortalReturnUrl: "https://app.example.com/billing",
    });
  });

  it("accepts a local http origin only for localhost", () => {
    expect(
      subscriptionReturnUrlsBuild("http://localhost:8787").checkoutCancelUrl,
    ).toBe("http://localhost:8787/billing");
  });

  it.each([
    ["an origin with a trailing slash", "https://app.example.com/"],
    ["an origin with a path", "https://app.example.com/app"],
    ["an origin with a query", "https://app.example.com?x=1"],
    ["a plain http origin", "http://app.example.com"],
    ["an origin with credentials", "https://user:pass@app.example.com"],
    ["a relative value", "/billing"],
    ["an empty value", ""],
  ])("refuses %s", (_name, origin) => {
    expect(() => subscriptionReturnUrlsBuild(origin)).toThrow(DomainError);
  });
});
