import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1SubscriptionRepository } from "@/adapter/repository/d1/d1SubscriptionRepository";
import type { Subscription } from "@/domain/entity/subscription";
import {
  createTestHarness,
  insertTenant,
  type TestHarness,
} from "@/test/harness";

const tenantId = "tenant-a";
const otherTenantId = "tenant-b";

function makeSubscription(overrides: Partial<Subscription> = {}): Subscription {
  return {
    tenantId,
    planCode: "small",
    status: "awaiting_first_payment",
    currentPeriodStartAt: "2026-01-01T00:00:00.000Z",
    currentPeriodEndAt: "2026-02-01T00:00:00.000Z",
    contractEndedAt: null,
    dataDeletedAt: null,
    notificationIdsAtLastOccurredAt: ["notification-a", "notification-b"],
    lastNotificationOccurredAt: "2026-01-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("D1 subscription repository", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1SubscriptionRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1SubscriptionRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("creates a subscription and returns the inserted row", async () => {
    const subscription = makeSubscription();

    await expect(repository.create(subscription)).resolves.toBe(true);
    await expect(repository.findByTenantId(tenantId)).resolves.toEqual(
      subscription,
    );
  });

  it("does not replace an existing subscription on create", async () => {
    const existing = makeSubscription();
    const duplicate = makeSubscription({
      planCode: "large",
      status: "active",
      version: 2,
    });

    await repository.create(existing);

    await expect(repository.create(duplicate)).resolves.toBe(false);
    await expect(repository.findByTenantId(tenantId)).resolves.toEqual(
      existing,
    );
  });

  it("returns null when the tenant has no subscription", async () => {
    await expect(repository.findByTenantId(tenantId)).resolves.toBeNull();
  });

  it("lists exactly the subscriptions matching each status", async () => {
    await insertTenant(harness.env.DB, otherTenantId);
    await insertTenant(harness.env.DB, "tenant-c");
    const subscriptions = [
      makeSubscription({ status: "active" }),
      makeSubscription({
        tenantId: otherTenantId,
        status: "suspended",
        planCode: "middle",
      }),
      makeSubscription({
        tenantId: "tenant-c",
        status: "active",
        planCode: "large",
        version: 2,
      }),
    ];
    for (const subscription of subscriptions) {
      await repository.create(subscription);
    }

    const cases: Array<{
      status: Subscription["status"];
      expected: Subscription[];
    }> = [
      { status: "active", expected: [subscriptions[0], subscriptions[2]] },
      { status: "suspended", expected: [subscriptions[1]] },
      { status: "ended", expected: [] },
    ];
    for (const testCase of cases) {
      await expect(repository.listByStatus(testCase.status)).resolves.toEqual(
        testCase.expected,
      );
    }
  });

  it("replaces a subscription when the expected version matches", async () => {
    const existing = makeSubscription({ version: 3 });
    const replacement = makeSubscription({
      status: "ended",
      contractEndedAt: "2026-03-01T00:00:00.000Z",
      dataDeletedAt: "2026-06-01T00:00:00.000Z",
      notificationIdsAtLastOccurredAt: ["notification-c"],
      lastNotificationOccurredAt: "2026-03-01T12:00:00.000Z",
      version: 4,
    });
    await repository.create(existing);

    await expect(repository.replaceIfVersion(replacement, 3)).resolves.toBe(
      true,
    );
    await expect(repository.findByTenantId(tenantId)).resolves.toEqual(
      replacement,
    );
  });

  it("does not replace a subscription when the expected version differs", async () => {
    const existing = makeSubscription({ version: 3 });
    const replacement = makeSubscription({ status: "active", version: 4 });
    await repository.create(existing);

    await expect(repository.replaceIfVersion(replacement, 2)).resolves.toBe(
      false,
    );
    await expect(repository.findByTenantId(tenantId)).resolves.toEqual(
      existing,
    );
  });

  it("does not create a row when replacing a missing subscription", async () => {
    const replacement = makeSubscription({ version: 2 });

    await expect(repository.replaceIfVersion(replacement, 1)).resolves.toBe(
      false,
    );
    await expect(repository.findByTenantId(tenantId)).resolves.toBeNull();
  });

  it("allows exactly one concurrent replacement for the same expected version", async () => {
    const existing = makeSubscription({ version: 1 });
    const firstReplacement = makeSubscription({
      status: "active",
      version: 2,
    });
    const secondReplacement = makeSubscription({
      status: "suspended",
      version: 3,
    });
    await repository.create(existing);

    const results = await Promise.all([
      repository.replaceIfVersion(firstReplacement, 1),
      repository.replaceIfVersion(secondReplacement, 1),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    const stored = await repository.findByTenantId(tenantId);
    expect(stored?.version).toBe(results[0] ? 2 : 3);
    expect(stored).toEqual(results[0] ? firstReplacement : secondReplacement);
  });

  it("round-trips nullable subscription fields as null", async () => {
    const subscription = makeSubscription({
      currentPeriodStartAt: null,
      currentPeriodEndAt: null,
      contractEndedAt: null,
      dataDeletedAt: null,
      lastNotificationOccurredAt: null,
    });

    await repository.create(subscription);

    await expect(repository.findByTenantId(tenantId)).resolves.toEqual(
      subscription,
    );
  });

  it("keeps the subscription record after its tenant row is deleted", async () => {
    const subscription = makeSubscription();
    await expect(repository.create(subscription)).resolves.toBe(true);

    const deleteResult = await harness.env.DB.prepare(
      "DELETE FROM tenants WHERE id = ?",
    )
      .bind(tenantId)
      .run();
    expect(deleteResult.success).toBe(true);

    await expect(repository.findByTenantId(tenantId)).resolves.toEqual(
      subscription,
    );
  });
});
