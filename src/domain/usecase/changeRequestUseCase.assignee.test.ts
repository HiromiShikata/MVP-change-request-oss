import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import { changeRequestCreate } from "@/domain/usecase/changeRequestUseCase";
import {
  assignRole,
  createTestHarness,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { dependenciesOf } from "@/worker";

const tenantA = "tenant-a";
const tenantB = "tenant-b";

const owner: Actor = {
  id: "owner-a",
  name: "Owner A",
  email: "owner-a@example.com",
  tenantId: tenantA,
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

let harness: TestHarness;

async function seedUsers(): Promise<void> {
  await insertUser(harness.env.DB, {
    id: owner.id,
    tenantId: tenantA,
    email: owner.email,
    name: owner.name,
    password: "Password-123",
  });
  await insertUser(harness.env.DB, {
    id: "user-a",
    tenantId: tenantA,
    email: "user-a@example.com",
    name: "User A",
  });
  await insertUser(harness.env.DB, {
    id: "user-b",
    tenantId: tenantB,
    email: "user-b@example.com",
    name: "User B",
  });
  await insertRole(harness.env.DB, {
    id: "role-a",
    tenantId: tenantA,
    name: "Owner role A",
    fixed: 1,
  });
  await insertRole(harness.env.DB, {
    id: "role-b",
    tenantId: tenantB,
    name: "Owner role B",
    fixed: 1,
  });
  await assignRole(harness.env.DB, owner.id, "role-a");
  await assignRole(harness.env.DB, "user-a", "role-a");
  await assignRole(harness.env.DB, "user-b", "role-b");
}

async function countRequests(): Promise<number> {
  const row = await harness.env.DB.prepare(
    "SELECT count(*) count FROM change_requests WHERE tenant_id=?",
  )
    .bind(tenantA)
    .first<{ count: number }>();
  return row?.count ?? 0;
}

function createInput(assignedUserId: string | null) {
  return {
    title: "Change request",
    body: "Requested change",
    receivedOn: "2026-12-01",
    customerSystemId: null,
    assignedUserId,
  };
}

describe("changeRequestCreate assignee check", { timeout: 60000 }, () => {
  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantA, "Tenant A");
    await insertTenant(harness.env.DB, tenantB, "Tenant B");
    await seedUsers();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it("stores a request only for an assignee the same change-request assign rule accepts", async () => {
    const dependencies = dependenciesOf(harness.env, "http://localhost:8787");
    const rejected = [
      { name: "missing user", assignedUserId: "user-missing" },
      { name: "user of another tenant", assignedUserId: "user-b" },
    ];
    for (const testCase of rejected) {
      await expect(
        changeRequestCreate(
          dependencies,
          owner,
          createInput(testCase.assignedUserId),
        ),
      ).rejects.toBeInstanceOf(DomainError);
      expect(
        await countRequests(),
        `${testCase.name} must not be stored`,
      ).toBe(0);
    }

    const created = await changeRequestCreate(
      dependencies,
      owner,
      createInput("user-a"),
    );
    expect(created).toBeDefined();
    expect(await countRequests()).toBe(1);
  });

  it("keeps a request without an assignee", async () => {
    const dependencies = dependenciesOf(harness.env, "http://localhost:8787");
    await changeRequestCreate(dependencies, owner, createInput(null));
    expect(await countRequests()).toBe(1);
  });
});
