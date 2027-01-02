import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { ChangeRequestRecord } from "@/domain/usecase/adapter-interface/repository/changeRequestRepository";
import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { D1ChangeRequestRepository } from "./d1ChangeRequestRepository";

const tenantId = "tenant-quota";
const actorId = "user-quota";
const monthStart = "2027-01-01T00:00:00.000Z";
const occurredAt = "2027-01-02T00:00:00.000Z";

function requestRecord(id: string): ChangeRequestRecord {
  return {
    id,
    tenantId,
    customerSystemId: "system-quota",
    assignedUserId: null,
    title: `Request ${id}`,
    body: "Body",
    receivedOn: "2027-01-02",
    status: "drafting",
    createdAt: occurredAt,
  };
}

function reservation(id: string, limit: number | null) {
  return {
    tenantId,
    actorId,
    monthStart,
    limit,
    occurredAt,
    draftRequestedHistoryId: `draft-${id}`,
  };
}

describe("D1 change request draft quota", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1ChangeRequestRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1ChangeRequestRepository(harness.env.DB);
  }, 300000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
    await insertUser(harness.env.DB, {
      id: actorId,
      tenantId,
      email: "quota@example.test",
      name: "Quota user",
    });
    await harness.env.DB.prepare(
      "INSERT INTO customers(id,tenant_id,name,status,created_at) VALUES(?,?,?,?,?)",
    )
      .bind("customer-quota", tenantId, "Customer", "active", occurredAt)
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO customer_systems(id,customer_id,tenant_id,name,product,version) VALUES(?,?,?,?,?,?)",
    )
      .bind("system-quota", "customer-quota", tenantId, "System", null, null)
      .run();
  });

  async function draftRequestedCount(): Promise<number> {
    const row = await harness.env.DB.prepare(
      "SELECT count(*) count FROM change_request_histories WHERE tenant_id=? AND action='draft_requested'",
    )
      .bind(tenantId)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }

  async function requestCount(): Promise<number> {
    const row = await harness.env.DB.prepare(
      "SELECT count(*) count FROM change_requests WHERE tenant_id=?",
    )
      .bind(tenantId)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }

  async function statusOf(id: string): Promise<string | null> {
    const row = await harness.env.DB.prepare(
      "SELECT status FROM change_requests WHERE id=?",
    )
      .bind(id)
      .first<{ status: string }>();
    return row?.status ?? null;
  }

  it("admits exactly one of two simultaneous requests for the last slot", async () => {
    const results = await Promise.all([
      repository.changeRequestCreateWithDraftQuota(
        requestRecord("cr-1"),
        "created-cr-1",
        reservation("cr-1", 1),
      ),
      repository.changeRequestCreateWithDraftQuota(
        requestRecord("cr-2"),
        "created-cr-2",
        reservation("cr-2", 1),
      ),
    ]);

    expect(results.filter((admitted) => admitted).length).toBe(1);
    expect(await requestCount()).toBe(1);
    expect(await draftRequestedCount()).toBe(1);
  });

  it("refuses a request once the month's quota is used and writes nothing", async () => {
    expect(
      await repository.changeRequestCreateWithDraftQuota(
        requestRecord("cr-1"),
        "created-cr-1",
        reservation("cr-1", 1),
      ),
    ).toBe(true);

    expect(
      await repository.changeRequestCreateWithDraftQuota(
        requestRecord("cr-2"),
        "created-cr-2",
        reservation("cr-2", 1),
      ),
    ).toBe(false);
    expect(await requestCount()).toBe(1);
    expect(await draftRequestedCount()).toBe(1);
  });

  it("releases the reserved slot when the draft could not be queued", async () => {
    await repository.changeRequestCreateWithDraftQuota(
      requestRecord("cr-1"),
      "created-cr-1",
      reservation("cr-1", 1),
    );

    await repository.changeRequestReleaseDraftQuota(
      tenantId,
      "cr-1",
      "draft-cr-1",
    );

    expect(await statusOf("cr-1")).toBe("draft_failed");
    expect(await draftRequestedCount()).toBe(0);
    expect(
      await repository.changeRequestCreateWithDraftQuota(
        requestRecord("cr-2"),
        "created-cr-2",
        reservation("cr-2", 1),
      ),
    ).toBe(true);
  });

  it("restarts a failed draft only when a slot is free", async () => {
    await repository.changeRequestCreateWithDraftQuota(
      requestRecord("cr-1"),
      "created-cr-1",
      reservation("cr-1", 1),
    );
    await repository.changeRequestReleaseDraftQuota(
      tenantId,
      "cr-1",
      "draft-cr-1",
    );
    await repository.changeRequestCreateWithDraftQuota(
      requestRecord("cr-2"),
      "created-cr-2",
      reservation("cr-2", null),
    );

    expect(
      await repository.changeRequestRestartDraftWithinQuota(
        tenantId,
        "cr-1",
        reservation("cr-1-retry", 1),
      ),
    ).toBe(false);
    expect(await statusOf("cr-1")).toBe("draft_failed");
    expect(await draftRequestedCount()).toBe(1);

    await repository.changeRequestReleaseDraftQuota(
      tenantId,
      "cr-2",
      "draft-cr-2",
    );
    expect(
      await repository.changeRequestRestartDraftWithinQuota(
        tenantId,
        "cr-1",
        reservation("cr-1-retry", 1),
      ),
    ).toBe(true);
    expect(await statusOf("cr-1")).toBe("drafting");
    expect(await draftRequestedCount()).toBe(1);
  });
});
