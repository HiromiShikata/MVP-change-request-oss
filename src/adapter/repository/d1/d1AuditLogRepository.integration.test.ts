import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { D1AuditLogRepository } from "@/adapter/repository/d1/d1AuditLogRepository";
import type { AuditLog, AuditLogQuery } from "@/domain/entity/auditLog";
import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";

const tenantId = "tenant-a";
const otherTenantId = "tenant-b";

function logFor(id: string, overrides: Partial<AuditLog>): AuditLog {
  return {
    id,
    tenantId,
    actorUserId: "user-a",
    operation: "role.create",
    objectType: "Role",
    objectId: "role-a",
    outcome: "succeeded",
    occurredAt: "2027-01-10T00:00:00.000Z",
    ...overrides,
  };
}

function queryFor(overrides: Partial<AuditLogQuery>): AuditLogQuery {
  return {
    tenantId,
    fromUtc: "2027-01-01T00:00:00.000Z",
    toUtc: "2027-02-01T00:00:00.000Z",
    userId: null,
    operation: null,
    limit: 100,
    offset: 0,
    ...overrides,
  };
}

describe("D1AuditLogRepository", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1AuditLogRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1AuditLogRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
    await insertTenant(harness.env.DB, otherTenantId);
    await insertUser(harness.env.DB, {
      id: "user-a",
      tenantId,
      email: "a@example.test",
      name: "A",
    });
    await insertUser(harness.env.DB, {
      id: "user-b",
      tenantId,
      email: "b@example.test",
      name: "B",
    });
    await repository.append(
      logFor("log-1", { occurredAt: "2027-01-01T00:00:00.000Z" }),
    );
    await repository.append(
      logFor("log-2", {
        actorUserId: "user-b",
        operation: "user.update",
        occurredAt: "2027-01-15T00:00:00.000Z",
      }),
    );
    await repository.append(
      logFor("log-3", {
        actorUserId: "user-a",
        operation: "user.update",
        outcome: "failed",
        occurredAt: "2027-01-20T00:00:00.000Z",
      }),
    );
    await repository.append(
      logFor("log-4", { occurredAt: "2027-02-01T00:00:00.000Z" }),
    );
    await repository.append(
      logFor("log-5", {
        tenantId: otherTenantId,
        occurredAt: "2027-01-05T00:00:00.000Z",
      }),
    );
    await repository.append(
      logFor("log-6", {
        tenantId: null,
        actorUserId: null,
        occurredAt: "2027-01-06T00:00:00.000Z",
      }),
    );
  }, 60000);

  afterAll(async () => {
    await harness.close();
  }, 60000);

  it("returns the records of one tenant in a half-open UTC period, newest first, with the total", async () => {
    const result = await repository.list(queryFor({}));

    expect(result.total).toBe(3);
    expect(result.items.map((item) => item.id)).toEqual([
      "log-3",
      "log-2",
      "log-1",
    ]);
    expect(result.items[0]).toEqual(
      logFor("log-3", {
        actorUserId: "user-a",
        operation: "user.update",
        outcome: "failed",
        occurredAt: "2027-01-20T00:00:00.000Z",
      }),
    );
  });

  it.each([
    { label: "by user", query: { userId: "user-b" }, ids: ["log-2"] },
    {
      label: "by operation",
      query: { operation: "user.update" as const },
      ids: ["log-3", "log-2"],
    },
    {
      label: "by user and operation",
      query: { userId: "user-a", operation: "user.update" as const },
      ids: ["log-3"],
    },
    {
      label: "by a period with no record",
      query: {
        fromUtc: "2026-01-01T00:00:00.000Z",
        toUtc: "2026-02-01T00:00:00.000Z",
      },
      ids: [],
    },
  ])("filters $label", async ({ query, ids }) => {
    const result = await repository.list(queryFor(query));

    expect(result.items.map((item) => item.id)).toEqual(ids);
    expect(result.total).toBe(ids.length);
  });

  it.each([
    {
      label: "the first page",
      limit: 2,
      offset: 0,
      ids: ["log-3", "log-2"],
      total: 3,
    },
    { label: "the second page", limit: 2, offset: 2, ids: ["log-1"], total: 3 },
    { label: "a page past the end", limit: 2, offset: 10, ids: [], total: 3 },
  ])("pages $label", async ({ limit, offset, ids, total }) => {
    const result = await repository.list(queryFor({ limit, offset }));

    expect(result.items.map((item) => item.id)).toEqual(ids);
    expect(result.total).toBe(total);
  });

  it("exposes only append and list, so application code has no update or delete path for a record", () => {
    expect(
      Object.getOwnPropertyNames(D1AuditLogRepository.prototype).sort(),
    ).toEqual(["append", "constructor", "list"]);
  });

  it("rejects an UPDATE of a stored record in the database and leaves the record unchanged", async () => {
    await expect(
      harness.env.DB.prepare("UPDATE audit_logs SET operation = ? WHERE id = ?")
        .bind("role.delete", "log-1")
        .run(),
    ).rejects.toThrow(/append-only/);

    const result = await repository.list(queryFor({}));
    expect(result.items.find((item) => item.id === "log-1")?.operation).toBe(
      "role.create",
    );
  });

  it("rejects a DELETE of stored records in the database when the tenant has no deletion permit", async () => {
    await expect(
      harness.env.DB.prepare("DELETE FROM audit_logs WHERE tenant_id = ?")
        .bind(tenantId)
        .run(),
    ).rejects.toThrow(/deletion permit/);

    const remaining = await harness.env.DB.prepare(
      "SELECT COUNT(*) AS total FROM audit_logs WHERE tenant_id = ?",
    )
      .bind(tenantId)
      .first<{ total: number }>();
    expect(remaining?.total).toBe(4);
  });

  it("removes every record of a tenant that has a deletion permit, without affecting other tenants", async () => {
    await harness.env.DB.batch([
      harness.env.DB.prepare(
        "INSERT INTO audit_log_deletion_permits (tenant_id, granted_at) VALUES (?, ?)",
      ).bind(tenantId, "2027-05-01T00:00:00.000Z"),
      harness.env.DB.prepare("DELETE FROM audit_logs WHERE tenant_id = ?").bind(
        tenantId,
      ),
      harness.env.DB.prepare(
        "DELETE FROM audit_log_deletion_permits WHERE tenant_id = ?",
      ).bind(tenantId),
    ]);

    expect((await repository.list(queryFor({}))).total).toBe(0);
    expect(
      (await repository.list(queryFor({ tenantId: otherTenantId }))).total,
    ).toBe(1);
  });
});
