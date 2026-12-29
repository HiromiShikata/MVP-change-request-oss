import { describe, expect, it } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import type { Subscription } from "@/domain/entity/subscription";
import {
  SUBSCRIPTION_PLANS,
  type SubscriptionPlanCode,
  subscriptionPlanTaxExcludedPriceJpy,
} from "@/domain/entity/subscriptionPlan";
import type { Tenant } from "@/domain/entity/tenant";
import type { PaymentGateway } from "@/domain/usecase/adapter-interface/paymentGateway";
import type { SubscriptionRepository } from "@/domain/usecase/adapter-interface/repository/subscriptionRepository";
import type { TenantRepository } from "@/domain/usecase/adapter-interface/repository/tenantRepository";
import type { TenantUsageReader } from "@/domain/usecase/adapter-interface/tenantUsageReader";
import type { SubscriptionBillingDependencies } from "@/domain/usecase/subscriptionBillingDependencies";
import {
  subscriptionAiDraftStartCheck,
  subscriptionCurrentContractGet,
  subscriptionUserAdditionCheck,
} from "@/domain/usecase/subscriptionContractUseCase";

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

const activeSubscription = (
  planCode: SubscriptionPlanCode,
  overrides: Partial<Subscription> = {},
): Subscription => ({
  tenantId: "tenant-1",
  planCode,
  status: "active",
  currentPeriodStartAt: "2027-01-01T00:00:00.000Z",
  currentPeriodEndAt: "2027-01-31T00:00:00.000Z",
  contractEndedAt: null,
  dataDeletedAt: null,
  notificationIdsAtLastOccurredAt: [],
  lastNotificationOccurredAt: null,
  version: 4,
  ...overrides,
});

class MemoryContractDependencies {
  subscriptions = new Map<string, Subscription>();
  tenants = new Map<string, Tenant>();
  users = 0;
  drafts = 0;
  draftSince: string[] = [];
  nowValue = new Date("2027-01-15T00:00:00.000Z");

  dependencies(): SubscriptionBillingDependencies {
    const subscriptions: SubscriptionRepository = {
      findByTenantId: async (tenantId) =>
        this.subscriptions.get(tenantId) ?? null,
      listByStatus: async () => [],
      create: async () => false,
      replaceIfVersion: async (subscription, expectedVersion) => {
        if (
          this.subscriptions.get(subscription.tenantId)?.version !==
          expectedVersion
        )
          return false;
        this.subscriptions.set(subscription.tenantId, subscription);
        return true;
      },
    };
    const tenantRepository = {
      findById: async (id: string) => this.tenants.get(id) ?? null,
    } as unknown as TenantRepository;
    const tenantUsage: TenantUsageReader = {
      countUsers: async () => this.users,
      countAiDraftsSince: async (_tenantId, sinceAt) => {
        this.draftSince.push(sinceAt);
        return this.drafts;
      },
    };
    const paymentGateway: PaymentGateway = {
      createCardCheckoutSession: async () => ({
        url: "https://checkout.example/session",
      }),
      createCustomerPortalSession: async () => ({
        url: "https://portal.example/session",
      }),
      parseVerifiedNotification: async () => ({ outcome: "not_relevant" }),
    };
    return {
      now: () => new Date(this.nowValue),
      subscriptions,
      paymentGateway,
      tenantDataExporter: {
        exportAllTenantData: async () => {
          throw new Error("not used");
        },
      },
      tenantDataDeleter: {
        deleteAllTenantData: async () => {
          throw new Error("not used");
        },
      },
      publicOrigin: "https://app.example.com",
      tenantUsage,
      tenants: tenantRepository,
    };
  }
}

describe("subscription current contract", () => {
  it("reports no contract for a tenant without a subscription", async () => {
    const memory = new MemoryContractDependencies();
    await expect(
      subscriptionCurrentContractGet(memory.dependencies(), owner),
    ).resolves.toEqual({ kind: "no_contract" });
  });

  it("returns the status, plan, amounts, limits, counts and dates of the contract", async () => {
    const memory = new MemoryContractDependencies();
    memory.subscriptions.set("tenant-1", activeSubscription("middle"));
    memory.users = 7;
    memory.drafts = 42;
    await expect(
      subscriptionCurrentContractGet(memory.dependencies(), owner),
    ).resolves.toEqual({
      kind: "contract",
      status: "active",
      plan: {
        code: "middle",
        displayName: "標準",
        taxIncludedPriceJpy: SUBSCRIPTION_PLANS.middle.taxIncludedPriceJpy,
        taxExcludedPriceJpy: subscriptionPlanTaxExcludedPriceJpy(
          SUBSCRIPTION_PLANS.middle,
        ),
        userLimit: SUBSCRIPTION_PLANS.middle.userLimit,
        monthlyAiDraftLimit: SUBSCRIPTION_PLANS.middle.monthlyAiDraftLimit,
      },
      currentUserCount: 7,
      aiDraftsUsedInContractPeriod: 42,
      currentPeriodStartAt: "2027-01-01T00:00:00.000Z",
      currentPeriodEndAt: "2027-01-31T00:00:00.000Z",
      contractEndedAt: null,
      dataDeletedAt: null,
      dataDeletionDueAt: null,
    });
    expect(memory.draftSince).toEqual(["2027-01-01T00:00:00.000Z"]);
  });

  it("reports the deletion due date of an ended contract and zero drafts before the first period", async () => {
    const memory = new MemoryContractDependencies();
    memory.subscriptions.set(
      "tenant-1",
      activeSubscription("small", {
        status: "awaiting_first_payment",
        currentPeriodStartAt: null,
        currentPeriodEndAt: null,
      }),
    );
    memory.drafts = 9;
    await expect(
      subscriptionCurrentContractGet(memory.dependencies(), owner),
    ).resolves.toMatchObject({
      kind: "contract",
      status: "awaiting_first_payment",
      aiDraftsUsedInContractPeriod: 0,
    });
    expect(memory.draftSince).toHaveLength(0);

    memory.subscriptions.set(
      "tenant-1",
      activeSubscription("small", {
        status: "ended",
        contractEndedAt: "2027-01-31T00:00:00.000Z",
      }),
    );
    await expect(
      subscriptionCurrentContractGet(memory.dependencies(), owner),
    ).resolves.toMatchObject({
      kind: "contract",
      dataDeletionDueAt: "2027-05-01T00:00:00.000Z",
    });
  });
});

describe("usage checks", () => {
  it.each([
    [
      "allows adding one user under the limit",
      activeSubscription("small"),
      4,
      1,
      { allowed: true },
    ],
    [
      "refuses adding one user at the limit",
      activeSubscription("small"),
      5,
      1,
      { allowed: false, reason: "user_limit_reached", limit: 5 },
    ],
    [
      "refuses a file import that would pass the limit",
      activeSubscription("small"),
      3,
      3,
      { allowed: false, reason: "user_limit_reached", limit: 5 },
    ],
    [
      "allows a file import that ends exactly at the limit",
      activeSubscription("small"),
      3,
      2,
      { allowed: true },
    ],
    [
      "refuses user addition while suspended",
      activeSubscription("small", { status: "suspended" }),
      0,
      1,
      { allowed: false, reason: "subscription_inactive" },
    ],
    [
      "allows user addition for a tenant without a contract",
      null,
      100,
      1,
      { allowed: true },
    ],
  ])("%s", async (_name, subscription, users, adding, expected) => {
    const memory = new MemoryContractDependencies();
    if (subscription !== null)
      memory.subscriptions.set("tenant-1", subscription);
    memory.users = users;
    await expect(
      subscriptionUserAdditionCheck(memory.dependencies(), "tenant-1", adding),
    ).resolves.toEqual(expected);
  });

  it("refuses an addition count below one", async () => {
    const memory = new MemoryContractDependencies();
    await expect(
      subscriptionUserAdditionCheck(memory.dependencies(), "tenant-1", 0),
    ).rejects.toMatchObject({ kind: "invalid" });
  });

  it("refuses an AI draft once the contract period count reaches the plan limit", async () => {
    const memory = new MemoryContractDependencies();
    memory.subscriptions.set("tenant-1", activeSubscription("small"));
    memory.drafts = 99;
    await expect(
      subscriptionAiDraftStartCheck(memory.dependencies(), "tenant-1"),
    ).resolves.toEqual({ allowed: true });
    memory.drafts = 100;
    await expect(
      subscriptionAiDraftStartCheck(memory.dependencies(), "tenant-1"),
    ).resolves.toEqual({
      allowed: false,
      reason: "ai_draft_limit_reached",
      limit: 100,
      resetsAt: "2027-01-31T00:00:00.000Z",
    });
  });

  it("keeps the monthly usage limit for a tenant without a contract", async () => {
    const memory = new MemoryContractDependencies();
    memory.tenants.set("tenant-1", {
      id: "tenant-1",
      monthlyUsageLimit: 3,
    } as unknown as Tenant);
    memory.drafts = 2;
    await expect(
      subscriptionAiDraftStartCheck(memory.dependencies(), "tenant-1"),
    ).resolves.toEqual({ allowed: true });
    expect(memory.draftSince).toEqual(["2027-01-01T00:00:00.000Z"]);
    memory.drafts = 3;
    await expect(
      subscriptionAiDraftStartCheck(memory.dependencies(), "tenant-1"),
    ).resolves.toEqual({
      allowed: false,
      reason: "ai_draft_limit_reached",
      limit: 3,
      resetsAt: "2027-02-01T00:00:00.000Z",
    });
  });

  it("allows AI drafts without a monthly limit for a tenant without a contract", async () => {
    const memory = new MemoryContractDependencies();
    memory.tenants.set("tenant-1", {
      id: "tenant-1",
      monthlyUsageLimit: null,
    } as unknown as Tenant);
    memory.drafts = 1000;
    await expect(
      subscriptionAiDraftStartCheck(memory.dependencies(), "tenant-1"),
    ).resolves.toEqual({ allowed: true });
  });

  it("refuses AI drafts while suspended", async () => {
    const memory = new MemoryContractDependencies();
    memory.subscriptions.set(
      "tenant-1",
      activeSubscription("small", { status: "suspended" }),
    );
    await expect(
      subscriptionAiDraftStartCheck(memory.dependencies(), "tenant-1"),
    ).resolves.toEqual({ allowed: false, reason: "subscription_inactive" });
  });
});
