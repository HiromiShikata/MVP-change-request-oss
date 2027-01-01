import { describe, expect, it } from "vitest";
import type { Subscription } from "@/domain/entity/subscription";
import { subscriptionAccessDecide } from "@/domain/entity/subscriptionAccess";

const subscription = (status: Subscription["status"]): Subscription => ({
  tenantId: "tenant-1",
  planCode: "small",
  status,
  currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
  currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
  contractEndedAt: status === "ended" ? "2026-11-30T00:00:00.000Z" : null,
  dataDeletedAt: null,
  notificationIdsAtLastOccurredAt: [],
  lastNotificationOccurredAt: null,
  version: 0,
});

describe("subscription access", () => {
  it.each([
    [null, "use", false],
    [null, "manage_billing", true],
    [null, "export_data", true],
    ["active", "use", true],
    ["active", "manage_billing", true],
    ["active", "export_data", true],
    ["cancellation_reserved", "manage_billing", true],
    ["cancellation_reserved", "export_data", true],
    ["awaiting_first_payment", "use", false],
    ["awaiting_first_payment", "manage_billing", true],
    ["awaiting_first_payment", "export_data", false],
    ["suspended", "use", false],
    ["suspended", "manage_billing", true],
    ["suspended", "export_data", true],
    ["ended", "use", false],
    ["ended", "manage_billing", true],
    ["ended", "export_data", true],
  ] as const)("decides %s for %s", (status, action, allowed) => {
    const result = subscriptionAccessDecide({
      subscription: status === null ? null : subscription(status),
      isOwner: true,
      action,
      now: new Date("2026-12-01T00:00:00.000Z"),
    });
    expect(result.allowed).toBe(allowed);
  });

  it("gives a tenant without a contract a refusal reason apart from a suspended contract", () => {
    const now = new Date("2026-12-01T00:00:00.000Z");
    expect(
      subscriptionAccessDecide({
        subscription: null,
        isOwner: true,
        action: "use",
        now,
      }),
    ).toEqual({ allowed: false, reason: "contract_required" });
    expect(
      subscriptionAccessDecide({
        subscription: subscription("suspended"),
        isOwner: true,
        action: "use",
        now,
      }),
    ).toEqual({ allowed: false, reason: "subscription_inactive" });
  });

  it.each([
    ["2026-11-29T23:59:59.999Z", true],
    ["2026-11-30T00:00:00.000Z", false],
  ] as const)(
    "decides use of a cancellation_reserved contract at %s as %s",
    (now, allowed) => {
      expect(
        subscriptionAccessDecide({
          subscription: subscription("cancellation_reserved"),
          isOwner: true,
          action: "use",
          now: new Date(now),
        }).allowed,
      ).toBe(allowed);
    },
  );

  it.each(["manage_billing", "export_data"] as const)(
    "requires Owner for %s in every state",
    (action) => {
      expect(
        subscriptionAccessDecide({
          subscription: subscription("active"),
          isOwner: false,
          action,
          now: new Date("2026-11-15T00:00:00.000Z"),
        }),
      ).toEqual({ allowed: false, reason: "owner_only" });
    },
  );

  it("refuses ended data export on and after the due date and after deletion", () => {
    const ended = subscription("ended");
    expect(
      subscriptionAccessDecide({
        subscription: ended,
        isOwner: true,
        action: "export_data",
        now: new Date("2027-02-27T23:59:59.999Z"),
      }).allowed,
    ).toBe(true);
    expect(
      subscriptionAccessDecide({
        subscription: ended,
        isOwner: true,
        action: "export_data",
        now: new Date("2027-02-28T00:00:00.000Z"),
      }),
    ).toEqual({ allowed: false, reason: "data_export_expired" });
    expect(
      subscriptionAccessDecide({
        subscription: { ...ended, dataDeletedAt: "2027-01-01T00:00:00.000Z" },
        isOwner: true,
        action: "export_data",
        now: new Date("2026-12-01T00:00:00.000Z"),
      }),
    ).toEqual({ allowed: false, reason: "data_export_expired" });
  });
});
