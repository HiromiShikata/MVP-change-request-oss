import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1ChangeRequestRepository } from "@/adapter/repository/d1/d1ChangeRequestRepository";
import {
  createTestHarness,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";

const tenantA = "tenant-a";
const tenantB = "tenant-b";
const requestId = "request-a";

describe("D1 change request user joins", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1ChangeRequestRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1ChangeRequestRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantA, "Tenant A");
    await insertTenant(harness.env.DB, tenantB, "Tenant B");
    await insertUser(harness.env.DB, {
      id: "user-b",
      tenantId: tenantB,
      email: "user-b@example.com",
      name: "Tenant B Person",
    });
    await harness.env.DB.prepare(
      "INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, 'received', ?)",
    )
      .bind(
        requestId,
        tenantA,
        "user-b",
        "Title",
        "Body",
        "2026-12-01",
        new Date().toISOString(),
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO change_request_histories (id, tenant_id, change_request_id, user_id, action, occurred_at) VALUES (?, ?, ?, ?, 'created', ?)",
    )
      .bind(
        "history-a",
        tenantA,
        requestId,
        "user-b",
        new Date().toISOString(),
      )
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("never returns the name of a user from another tenant", async () => {
    const listed = await repository.changeRequestList(tenantA, "actor-a");
    const listedRow = listed.find((row) => row.id === requestId);
    expect(listedRow?.assignedUserName ?? null).toBeNull();

    const fetched = await repository.changeRequestGet(
      tenantA,
      "actor-a",
      requestId,
    );
    expect(fetched?.assignedUserName ?? null).toBeNull();

    const historyNames = (fetched?.histories ?? []).map(
      (history: { userName: string | null }) => history.userName ?? null,
    );
    expect(historyNames).toEqual([null]);
  });
});
