import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1SubscriptionRepository } from "@/adapter/repository/d1/d1SubscriptionRepository";
import {
  documentFileKey,
  documentFileKeyPrefix,
} from "@/domain/entity/documentFileKey";
import type { PaymentGateway } from "@/domain/usecase/adapter-interface/paymentGateway";
import type { TenantDataExporter } from "@/domain/usecase/adapter-interface/tenantDataExporter";
import type { SubscriptionDependencies } from "@/domain/usecase/subscriptionDependencies";
import {
  TenantDataDeletionFailedError,
  tenantDataDeletionRun,
} from "@/domain/usecase/subscriptionUseCase";
import { createTestHarness, type TestHarness } from "@/test/harness";
import { seedTenantData } from "@/test/tenantDataFixture";
import { D1R2TenantDataDeleter } from "./d1R2TenantDataDeleter";
import { TENANT_DATA_TABLES } from "./tenantDataTables";

const alphaTenantId = "tenant-alpha";
const betaTenantId = "tenant-beta";

async function countRows(
  database: D1Database,
  table: string,
  scopeSql: string,
  tenantId: string,
): Promise<number> {
  const result = await database
    .prepare(`SELECT COUNT(*) AS count FROM "${table}" WHERE (${scopeSql})`)
    .bind(tenantId)
    .first<{ count: number }>();
  return Number(result?.count ?? 0);
}

async function countAll(database: D1Database, table: string): Promise<number> {
  const result = await database
    .prepare(`SELECT COUNT(*) AS count FROM "${table}"`)
    .first<{ count: number }>();
  return Number(result?.count ?? 0);
}

async function tenantCounts(database: D1Database, tenantId: string) {
  const entries = await Promise.all(
    TENANT_DATA_TABLES.map(
      async (table) =>
        [
          table.table,
          await countRows(
            database,
            table.table,
            table.tenantScopeSql,
            tenantId,
          ),
        ] as const,
    ),
  );
  return Object.fromEntries(entries);
}

async function fileKeys(files: R2Bucket, prefix: string): Promise<string[]> {
  const listed = await files.list({ prefix });
  return listed.objects.map((object) => object.key).sort();
}

function failingDeleteBucket(
  files: R2Bucket,
  failure: () => boolean,
): R2Bucket {
  return {
    list: (options: R2ListOptions) => files.list(options),
    get: (key: string) => files.get(key),
    delete: async (keys: string | string[]) => {
      if (failure()) throw new Error("R2 delete is unavailable");
      return files.delete(keys);
    },
  } as unknown as R2Bucket;
}

describe("D1R2TenantDataDeleter", { timeout: 60000 }, () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await seedTenantData(
      harness.env.DB,
      harness.env.FILES,
      alphaTenantId,
      "alpha",
    );
    await seedTenantData(
      harness.env.DB,
      harness.env.FILES,
      betaTenantId,
      "beta",
    );
  }, 60000);

  afterAll(async () => harness.close());

  it("deletes every tenant-owned row and file of the tenant and keeps the other tenant and the subscription record", async () => {
    const database = harness.env.DB;
    const betaBefore = await tenantCounts(database, betaTenantId);
    const globalBefore = await countAll(database, "permission_scopes");
    await new D1R2TenantDataDeleter(
      database,
      harness.env.FILES,
    ).deleteAllTenantData(alphaTenantId);
    const alphaAfter = await tenantCounts(database, alphaTenantId);
    for (const table of TENANT_DATA_TABLES) {
      const expected = table.deletion === "retain" ? 1 : 0;
      expect({ table: table.table, rows: alphaAfter[table.table] }).toEqual({
        table: table.table,
        rows: expected,
      });
    }
    expect(await tenantCounts(database, betaTenantId)).toEqual(betaBefore);
    expect(await countAll(database, "permission_scopes")).toBe(globalBefore);
    expect(await countAll(database, "audit_log_deletion_permits")).toBe(0);
    expect(
      await database
        .prepare(
          "SELECT plan_code, status, version FROM subscriptions WHERE tenant_id = ?",
        )
        .bind(alphaTenantId)
        .first(),
    ).toEqual({ plan_code: "small", status: "active", version: 1 });
    expect(
      await fileKeys(harness.env.FILES, documentFileKeyPrefix(alphaTenantId)),
    ).toEqual([]);
    expect(
      await fileKeys(harness.env.FILES, documentFileKeyPrefix(betaTenantId)),
    ).toEqual([documentFileKey(betaTenantId, "beta-doc")]);
  });

  it("changes nothing when it runs again after a completed deletion", async () => {
    const database = harness.env.DB;
    const deleter = new D1R2TenantDataDeleter(database, harness.env.FILES);
    await deleter.deleteAllTenantData(alphaTenantId);
    const afterFirst = await tenantCounts(database, betaTenantId);
    await deleter.deleteAllTenantData(alphaTenantId);
    expect(await tenantCounts(database, betaTenantId)).toEqual(afterFirst);
    expect(
      await fileKeys(harness.env.FILES, documentFileKeyPrefix(alphaTenantId)),
    ).toEqual([]);
  });

  it("finishes the file deletion when the first run failed after the rows were deleted", async () => {
    const database = harness.env.DB;
    let failNext = true;
    const unavailable = failingDeleteBucket(harness.env.FILES, () => {
      if (!failNext) return false;
      failNext = false;
      return true;
    });
    await expect(
      new D1R2TenantDataDeleter(database, unavailable).deleteAllTenantData(
        alphaTenantId,
      ),
    ).rejects.toThrow("R2 delete is unavailable");
    expect(await tenantCounts(database, alphaTenantId)).toEqual(
      expect.objectContaining({ tenants: 0, documents: 0, subscriptions: 1 }),
    );
    expect(
      await fileKeys(harness.env.FILES, documentFileKeyPrefix(alphaTenantId)),
    ).toEqual([documentFileKey(alphaTenantId, "alpha-doc")]);
    await new D1R2TenantDataDeleter(
      database,
      harness.env.FILES,
    ).deleteAllTenantData(alphaTenantId);
    expect(
      await fileKeys(harness.env.FILES, documentFileKeyPrefix(alphaTenantId)),
    ).toEqual([]);
  });

  it("does not stop the daily run for the other tenant when one tenant's deletion fails, and reports the failure", async () => {
    const database = harness.env.DB;
    const now = new Date("2027-04-10T00:00:00.000Z");
    await database
      .prepare(
        "UPDATE subscriptions SET status = 'ended', contract_ended_at = ? WHERE tenant_id IN (?, ?)",
      )
      .bind("2027-01-01T00:00:00.000Z", alphaTenantId, betaTenantId)
      .run();
    const failingForAlpha = {
      list: (options: R2ListOptions) => harness.env.FILES.list(options),
      get: (key: string) => harness.env.FILES.get(key),
      delete: async (keys: string | string[]) => {
        const list = Array.isArray(keys) ? keys : [keys];
        if (
          list.some((key) =>
            key.startsWith(documentFileKeyPrefix(alphaTenantId)),
          )
        ) {
          throw new Error("R2 delete is unavailable");
        }
        return harness.env.FILES.delete(keys);
      },
    } as unknown as R2Bucket;
    const unusedExporter: TenantDataExporter = {
      exportAllTenantData: async () => {
        throw new Error("not used");
      },
    };
    const unusedPaymentGateway = {} as unknown as PaymentGateway;
    const dependencies = (files: R2Bucket): SubscriptionDependencies => ({
      subscriptions: new D1SubscriptionRepository(database),
      paymentGateway: unusedPaymentGateway,
      tenantDataExporter: unusedExporter,
      tenantDataDeleter: new D1R2TenantDataDeleter(database, files, () => now),
      now: () => now,
    });

    const firstError = await tenantDataDeletionRun(
      dependencies(failingForAlpha),
    ).catch((error: unknown) => error);
    expect(firstError).toBeInstanceOf(TenantDataDeletionFailedError);
    expect(firstError).toMatchObject({
      failures: [
        { tenantId: alphaTenantId, message: "R2 delete is unavailable" },
      ],
      deletedTenantIds: [betaTenantId],
    });
    expect(
      await database
        .prepare(
          "SELECT data_deleted_at FROM subscriptions WHERE tenant_id = ?",
        )
        .bind(betaTenantId)
        .first(),
    ).toEqual({ data_deleted_at: now.toISOString() });
    expect(
      await database
        .prepare(
          "SELECT data_deleted_at FROM subscriptions WHERE tenant_id = ?",
        )
        .bind(alphaTenantId)
        .first(),
    ).toEqual({ data_deleted_at: null });
    expect(await tenantCounts(database, betaTenantId)).toEqual(
      expect.objectContaining({ tenants: 0, documents: 0 }),
    );

    const secondResult = await tenantDataDeletionRun(
      dependencies(harness.env.FILES),
    );
    expect(secondResult).toEqual({ deletedTenantIds: [alphaTenantId] });
    expect(
      await fileKeys(harness.env.FILES, documentFileKeyPrefix(alphaTenantId)),
    ).toEqual([]);
  });
});
