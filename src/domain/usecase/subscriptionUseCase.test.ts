import { describe, expect, it } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import type { Subscription } from "@/domain/entity/subscription";
import type { SubscriptionNotification } from "@/domain/entity/subscriptionNotification";
import type { PaymentNotificationParseResult } from "@/domain/usecase/adapter-interface/paymentGateway";
import type { SubscriptionBillingDependencies } from "@/domain/usecase/subscriptionBillingDependencies";
import {
  subscriptionBillingPortalOpen,
  subscriptionCheckoutStart,
  subscriptionEndingsSettle,
  subscriptionNotificationApply,
  TenantDataDeletionFailedError,
  tenantDataDeletionRun,
  tenantDataExportRun,
} from "@/domain/usecase/subscriptionUseCase";

const owner: Actor = {
  id: "owner-1",
  name: "Owner",
  email: "owner@example.com",
  tenantId: "tenant-1",
  tenantName: "Tenant",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};
const member: Actor = { ...owner, id: "member-1", isOwner: false };
const awaiting: Subscription = {
  tenantId: "tenant-1",
  planCode: "small",
  status: "awaiting_first_payment",
  currentPeriodStartAt: null,
  currentPeriodEndAt: null,
  contractEndedAt: null,
  dataDeletedAt: null,
  notificationIdsAtLastOccurredAt: [],
  lastNotificationOccurredAt: null,
  version: 0,
};

class MemoryDependencies {
  subscriptions = new Map<string, Subscription>();
  checkoutCalls: unknown[] = [];
  portalCalls: unknown[] = [];
  parsedNotification: PaymentNotificationParseResult = {
    outcome: "signature_invalid",
  };
  createConflicts = 0;
  replaceConflicts = 0;
  exported: string[] = [];
  deleted: string[] = [];
  failingDeletionTenants = new Set<string>();
  nowValue = new Date("2027-02-28T00:00:00.000Z");

  dependencies(): SubscriptionBillingDependencies {
    return {
      now: () => new Date(this.nowValue),
      subscriptions: {
        findByTenantId: async (tenantId) =>
          this.subscriptions.get(tenantId) ?? null,
        listByStatus: async (status) =>
          [...this.subscriptions.values()].filter(
            (subscription) => subscription.status === status,
          ),
        create: async (subscription) => {
          if (this.createConflicts > 0) {
            this.createConflicts -= 1;
            return false;
          }
          if (this.subscriptions.has(subscription.tenantId)) return false;
          this.subscriptions.set(subscription.tenantId, subscription);
          return true;
        },
        replaceIfVersion: async (subscription, expectedVersion) => {
          if (this.replaceConflicts > 0) {
            this.replaceConflicts -= 1;
            return false;
          }
          const stored = this.subscriptions.get(subscription.tenantId);
          if (stored === undefined || stored.version !== expectedVersion)
            return false;
          this.subscriptions.set(subscription.tenantId, subscription);
          return true;
        },
      },
      paymentGateway: {
        createCardCheckoutSession: async (request) => {
          this.checkoutCalls.push(request);
          return { url: "https://checkout.example/session" };
        },
        createCustomerPortalSession: async (request) => {
          this.portalCalls.push(request);
          return { url: "https://portal.example/session" };
        },
        parseVerifiedNotification: async () => this.parsedNotification,
      },
      publicOrigin: "https://app.example.com",
      tenantUsage: {
        countUsers: async () => 0,
        countAiDraftsSince: async () => 0,
      },
      tenants: {
        findById: async () => null,
      } as unknown as SubscriptionBillingDependencies["tenants"],
      tenantDataExporter: {
        exportAllTenantData: async (tenantId) => {
          this.exported.push(tenantId);
          return {
            fileName: "tenant.zip",
            mediaType: "application/zip",
            body: new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array([1]));
                controller.close();
              },
            }),
          };
        },
      },
      tenantDataDeleter: {
        deleteAllTenantData: async (tenantId) => {
          if (this.failingDeletionTenants.has(tenantId))
            throw new Error(`delete failed: ${tenantId}`);
          this.deleted.push(tenantId);
        },
      },
    };
  }
}

describe("subscription use cases", () => {
  it("refuses checkout for a non-owner and conflicts for an existing active record", async () => {
    const memory = new MemoryDependencies();
    await expect(
      subscriptionCheckoutStart(memory.dependencies(), member, "small"),
    ).rejects.toMatchObject({ kind: "forbidden" });
    memory.subscriptions.set("tenant-1", { ...awaiting, status: "active" });
    await expect(
      subscriptionCheckoutStart(memory.dependencies(), owner, "small"),
    ).rejects.toMatchObject({ kind: "conflict" });
    expect(memory.checkoutCalls).toHaveLength(0);
  });

  it("creates a card checkout before saving a new awaiting subscription", async () => {
    const memory = new MemoryDependencies();
    await expect(
      subscriptionCheckoutStart(memory.dependencies(), owner, "middle"),
    ).resolves.toEqual({ url: "https://checkout.example/session" });
    expect(memory.checkoutCalls).toEqual([
      {
        tenantId: "tenant-1",
        planCode: "middle",
        returnUrls: {
          successUrl: "https://app.example.com/billing/checkout/return",
          cancelUrl: "https://app.example.com/billing",
        },
      },
    ]);
    expect(memory.subscriptions.get("tenant-1")).toEqual({
      ...awaiting,
      planCode: "middle",
    });
  });

  it("switches the plan when restarting checkout for an awaiting subscription", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", awaiting);

    await expect(
      subscriptionCheckoutStart(memory.dependencies(), owner, "large"),
    ).resolves.toEqual({ url: "https://checkout.example/session" });

    expect(memory.subscriptions.get("tenant-1")).toEqual({
      ...awaiting,
      planCode: "large",
      status: "awaiting_first_payment",
      version: 1,
    });
  });

  it("opens the billing portal only for an owner with a record", async () => {
    const memory = new MemoryDependencies();
    await expect(
      subscriptionBillingPortalOpen(memory.dependencies(), member),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await expect(
      subscriptionBillingPortalOpen(memory.dependencies(), owner),
    ).rejects.toMatchObject({ kind: "not_found" });
    memory.subscriptions.set("tenant-1", {
      ...awaiting,
      status: "active",
      currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
      currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
    });
    await expect(
      subscriptionBillingPortalOpen(memory.dependencies(), owner),
    ).resolves.toEqual({ url: "https://portal.example/session" });
  });

  it("applies a verified notification and does not save an unrelated one", async () => {
    const memory = new MemoryDependencies();
    const notification: SubscriptionNotification = {
      notificationId: "n-1",
      occurredAt: "2026-11-01T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_succeeded",
      planCode: "small",
      paidPeriodStartAt: "2026-11-01T00:00:00.000Z",
      paidPeriodEndAt: "2026-11-30T00:00:00.000Z",
    };
    memory.parsedNotification = { outcome: "verified", notification };
    await expect(
      subscriptionNotificationApply(memory.dependencies(), {
        payload: "payload",
        signature: "signature",
      }),
    ).rejects.toMatchObject({ kind: "not_found" });
    memory.parsedNotification = { outcome: "signature_invalid" };
    await expect(
      subscriptionNotificationApply(memory.dependencies(), {
        payload: "payload",
        signature: "signature",
      }),
    ).resolves.toEqual({ outcome: "signature_invalid" });
    memory.parsedNotification = { outcome: "not_relevant" };
    await expect(
      subscriptionNotificationApply(memory.dependencies(), {
        payload: "payload",
        signature: "signature",
      }),
    ).resolves.toEqual({ outcome: "not_relevant" });
    memory.subscriptions.set("tenant-1", awaiting);
    memory.parsedNotification = { outcome: "verified", notification };
    await expect(
      subscriptionNotificationApply(memory.dependencies(), {
        payload: "payload",
        signature: "signature",
      }),
    ).resolves.toEqual({ outcome: "applied" });
    expect(memory.subscriptions.get("tenant-1")?.status).toBe("active");
  });

  it("exports data for an owner and refuses export after the retention due date", async () => {
    const memory = new MemoryDependencies();
    const ended: Subscription = {
      ...awaiting,
      status: "ended",
      contractEndedAt: "2026-11-30T00:00:00.000Z",
    };
    memory.subscriptions.set("tenant-1", ended);
    memory.nowValue = new Date("2027-02-27T23:59:59.999Z");
    await expect(
      tenantDataExportRun(memory.dependencies(), owner),
    ).resolves.toMatchObject({ fileName: "tenant.zip" });
    memory.nowValue = new Date("2027-02-28T00:00:00.000Z");
    await expect(
      tenantDataExportRun(memory.dependencies(), owner),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("exports data for an owner of a tenant without a contract", async () => {
    const memory = new MemoryDependencies();
    await expect(
      tenantDataExportRun(memory.dependencies(), owner),
    ).resolves.toMatchObject({ fileName: "tenant.zip" });
  });

  it("continues deletion after one tenant fails and reports every failure", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-failed", {
      ...awaiting,
      tenantId: "tenant-failed",
      status: "ended",
      contractEndedAt: "2026-11-30T00:00:00.000Z",
    });
    memory.subscriptions.set("tenant-ok", {
      ...awaiting,
      tenantId: "tenant-ok",
      status: "ended",
      contractEndedAt: "2026-11-30T00:00:00.000Z",
    });
    memory.failingDeletionTenants.add("tenant-failed");
    await expect(
      tenantDataDeletionRun(memory.dependencies()),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof TenantDataDeletionFailedError &&
        error.failures
          .map((failure) => failure.tenantId)
          .includes("tenant-failed") &&
        error.deletedTenantIds.includes("tenant-ok")
      );
    });
    expect(memory.deleted).toEqual(["tenant-ok"]);
    expect(memory.subscriptions.get("tenant-ok")?.dataDeletedAt).toBe(
      "2027-02-28T00:00:00.000Z",
    );
  });
});

describe("subscription endings settle use case", () => {
  it.each([
    ["2026-12-30T23:59:59.999Z", "cancellation_reserved", [] as string[]],
    ["2026-12-31T00:00:00.000Z", "ended", ["tenant-1"]],
    ["2027-01-01T00:00:00.000Z", "ended", ["tenant-1"]],
  ] as const)(
    "at %s leaves the status %s and reports ended tenants %j",
    async (now, expectedStatus, expectedEndedTenantIds) => {
      const memory = new MemoryDependencies();
      memory.nowValue = new Date(now);
      memory.subscriptions.set("tenant-1", {
        ...awaiting,
        status: "cancellation_reserved",
        currentPeriodStartAt: "2026-12-01T00:00:00.000Z",
        currentPeriodEndAt: "2026-12-31T00:00:00.000Z",
      });

      const result = await subscriptionEndingsSettle(memory.dependencies());

      expect(result.endedTenantIds).toEqual(expectedEndedTenantIds);
      expect(memory.subscriptions.get("tenant-1")?.status).toBe(expectedStatus);
      expect(memory.subscriptions.get("tenant-1")?.contractEndedAt).toBe(
        expectedStatus === "ended" ? "2026-12-31T00:00:00.000Z" : null,
      );
    },
  );
});

describe("tenant data deletion due date", () => {
  const deletedAt = "2027-01-15T00:00:00.000Z";
  it.each([
    ["2027-02-27T23:59:59.999Z", null, [] as string[], null],
    [
      "2027-02-28T00:00:00.000Z",
      null,
      ["tenant-1"],
      "2027-02-28T00:00:00.000Z",
    ],
    ["2027-03-01T00:00:00.000Z", deletedAt, [] as string[], deletedAt],
  ] as const)(
    "at %s with dataDeletedAt %s deletes tenants %j and leaves dataDeletedAt %s",
    async (now, initialDataDeletedAt, expectedDeletedTenantIds, expectedDataDeletedAt) => {
      const memory = new MemoryDependencies();
      memory.nowValue = new Date(now);
      memory.subscriptions.set("tenant-1", {
        ...awaiting,
        status: "ended",
        currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
        currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
        contractEndedAt: "2026-11-30T00:00:00.000Z",
        dataDeletedAt: initialDataDeletedAt,
      });

      const result = await tenantDataDeletionRun(memory.dependencies());

      expect(result.deletedTenantIds).toEqual(expectedDeletedTenantIds);
      expect(memory.deleted).toEqual(expectedDeletedTenantIds);
      expect(memory.subscriptions.get("tenant-1")?.dataDeletedAt).toBe(
        expectedDataDeletedAt,
      );
    },
  );
});

describe("subscription write conflicts", () => {
  const paidNotification: SubscriptionNotification = {
    notificationId: "n-paid",
    occurredAt: "2026-11-01T00:00:00.000Z",
    tenantId: "tenant-1",
    kind: "payment_succeeded",
    planCode: "small",
    paidPeriodStartAt: "2026-11-01T00:00:00.000Z",
    paidPeriodEndAt: "2026-11-30T00:00:00.000Z",
  };

  it("applies a notification after one concurrent write conflict", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", { ...awaiting });
    memory.parsedNotification = {
      outcome: "verified",
      notification: paidNotification,
    };
    memory.replaceConflicts = 1;

    const result = await subscriptionNotificationApply(memory.dependencies(), {
      payload: "payload",
      signature: "signature",
    });

    expect(result).toEqual({ outcome: "applied" });
    expect(memory.subscriptions.get("tenant-1")).toMatchObject({
      status: "active",
      version: 1,
    });
  });

  it("stops with a conflict when every attempt conflicts", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", { ...awaiting });
    memory.parsedNotification = {
      outcome: "verified",
      notification: paidNotification,
    };
    memory.replaceConflicts = 3;

    await expect(
      subscriptionNotificationApply(memory.dependencies(), {
        payload: "payload",
        signature: "signature",
      }),
    ).rejects.toMatchObject({ kind: "conflict" });
    expect(memory.subscriptions.get("tenant-1")?.status).toBe(
      "awaiting_first_payment",
    );
  });

  it("reports the tenant whose settle write conflicts and leaves it for the next run", async () => {
    const memory = new MemoryDependencies();
    memory.nowValue = new Date("2026-12-01T00:00:00.000Z");
    memory.subscriptions.set("tenant-1", {
      ...awaiting,
      status: "cancellation_reserved",
      currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
      currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
    });
    memory.replaceConflicts = 1;

    const result = await subscriptionEndingsSettle(memory.dependencies());

    expect(result).toEqual({
      endedTenantIds: [],
      conflictedTenantIds: ["tenant-1"],
    });
    expect(memory.subscriptions.get("tenant-1")?.status).toBe(
      "cancellation_reserved",
    );
  });

  it("refuses a checkout plan switch when the record changed meanwhile", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", { ...awaiting });
    memory.replaceConflicts = 1;

    await expect(
      subscriptionCheckoutStart(memory.dependencies(), owner, "large"),
    ).rejects.toMatchObject({ kind: "conflict" });
  });

  it("refuses a first checkout when another request created the record meanwhile", async () => {
    const memory = new MemoryDependencies();
    memory.createConflicts = 1;

    await expect(
      subscriptionCheckoutStart(memory.dependencies(), owner, "small"),
    ).rejects.toMatchObject({ kind: "conflict" });
  });

  it("reports a tenant whose deletion write conflicts as a failure", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", {
      ...awaiting,
      status: "ended",
      currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
      currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
      contractEndedAt: "2026-11-30T00:00:00.000Z",
    });
    memory.replaceConflicts = 1;

    await expect(
      tenantDataDeletionRun(memory.dependencies()),
    ).rejects.toBeInstanceOf(TenantDataDeletionFailedError);
  });
});

describe("subscription payment after the contract ended", () => {
  it("keeps an ended contract ended when a payment success notification arrives after the end", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", {
      ...awaiting,
      status: "ended",
      currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
      currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
      contractEndedAt: "2026-11-30T00:00:00.000Z",
    });
    memory.parsedNotification = {
      outcome: "verified",
      notification: {
        notificationId: "n-after-end",
        occurredAt: "2027-03-01T00:00:00.000Z",
        tenantId: "tenant-1",
        kind: "payment_succeeded",
        planCode: "small",
        paidPeriodStartAt: "2027-03-01T00:00:00.000Z",
        paidPeriodEndAt: "2027-03-31T00:00:00.000Z",
      },
    };
    await expect(
      subscriptionNotificationApply(memory.dependencies(), {
        payload: "payload",
        signature: "signature",
      }),
    ).resolves.toEqual({ outcome: "not_relevant" });
    expect(memory.subscriptions.get("tenant-1")).toMatchObject({
      status: "ended",
      contractEndedAt: "2026-11-30T00:00:00.000Z",
      currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
    });
  });
});

describe("subscription return URLs and notification outcomes", () => {
  it("passes the portal return URL built from the configured origin", async () => {
    const memory = new MemoryDependencies();
    memory.subscriptions.set("tenant-1", {
      ...awaiting,
      status: "active",
      currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
      currentPeriodEndAt: "2026-11-30T00:00:00.000Z",
    });
    await subscriptionBillingPortalOpen(memory.dependencies(), owner);
    expect(memory.portalCalls).toEqual([
      {
        tenantId: "tenant-1",
        returnUrl: "https://app.example.com/billing",
      },
    ]);
  });

  it("reports a repeated verified notification as already received", async () => {
    const memory = new MemoryDependencies();
    const notification: SubscriptionNotification = {
      notificationId: "n-repeat",
      occurredAt: "2026-11-01T00:00:00.000Z",
      tenantId: "tenant-1",
      kind: "payment_succeeded",
      planCode: "small",
      paidPeriodStartAt: "2026-11-01T00:00:00.000Z",
      paidPeriodEndAt: "2026-11-30T00:00:00.000Z",
    };
    memory.subscriptions.set("tenant-1", { ...awaiting });
    memory.parsedNotification = { outcome: "verified", notification };
    const request = { payload: "payload", signature: "signature" };
    await expect(
      subscriptionNotificationApply(memory.dependencies(), request),
    ).resolves.toEqual({ outcome: "applied" });
    await expect(
      subscriptionNotificationApply(memory.dependencies(), request),
    ).resolves.toEqual({ outcome: "already_received" });
    expect(memory.subscriptions.get("tenant-1")?.version).toBe(1);
  });
});
