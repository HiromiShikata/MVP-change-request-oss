import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import { systemUpdate } from "@/domain/usecase/changeRequestUseCase";
import {
  assignRole,
  createTestHarness,
  grantScope,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { dependenciesOf } from "@/worker";

const tenantA = "tenant-a";
const tenantB = "tenant-b";
const systemA = "system-a";
const systemB = "system-b";

const updateInput = {
  name: "Updated system",
  product: "Product",
  version: "2",
};

describe("changeRequestUseCase systemUpdate scope", { timeout: 60000 }, () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantA, "Tenant A");
    await insertTenant(harness.env.DB, tenantB, "Tenant B");
    await insertUser(harness.env.DB, {
      id: "scoped-user",
      tenantId: tenantA,
      email: "scoped@example.com",
      name: "Scoped User",
    });
    await insertUser(harness.env.DB, {
      id: "owner-a",
      tenantId: tenantA,
      email: "owner-a@example.com",
      name: "Owner A",
    });
    await insertUser(harness.env.DB, {
      id: "owner-b",
      tenantId: tenantB,
      email: "owner-b@example.com",
      name: "Owner B",
    });
    await insertRole(harness.env.DB, {
      id: "scoped-role",
      tenantId: tenantA,
      name: "Customer manager",
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-a",
      tenantId: tenantA,
      name: "Owner A role",
      fixed: 1,
    });
    await insertRole(harness.env.DB, {
      id: "owner-role-b",
      tenantId: tenantB,
      name: "Owner B role",
      fixed: 1,
    });
    await assignRole(harness.env.DB, "scoped-user", "scoped-role");
    await assignRole(harness.env.DB, "owner-a", "owner-role-a");
    await assignRole(harness.env.DB, "owner-b", "owner-role-b");
    await grantScope(harness.env.DB, "scoped-role", "customer_management");
    await harness.env.DB.prepare(
      "INSERT INTO customers (id, tenant_id, name, status, created_at) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
    )
      .bind(
        "customer-a",
        tenantA,
        "Customer A",
        "active",
        new Date().toISOString(),
        "customer-b",
        tenantB,
        "Customer B",
        "active",
        new Date().toISOString(),
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO role_customers (id, role_id, customer_id) VALUES (?, ?, ?)",
    )
      .bind("scoped-customer-a", "scoped-role", "customer-a")
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO customer_systems (id, tenant_id, customer_id, name, product, version) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)",
    )
      .bind(
        systemA,
        tenantA,
        "customer-a",
        "System A",
        "Product A",
        "1",
        systemB,
        tenantB,
        "customer-b",
        "System B",
        "Product B",
        "1",
      )
      .run();
  }, 60000);

  afterAll(async () => {
    await harness.close();
  });

  it.each([
    {
      name: "scoped actor updates a system of the scoped customer",
      actor: {
        id: "scoped-user",
        name: "Scoped User",
        email: "scoped@example.com",
        tenantId: tenantA,
        tenantName: "Tenant A",
        isSuperAdmin: false,
        isOwner: false,
        permissions: ["customer_management"],
      } satisfies Actor,
      systemId: systemA,
      succeeds: true,
    },
    {
      name: "scoped actor cannot update another customer's system",
      actor: {
        id: "scoped-user",
        name: "Scoped User",
        email: "scoped@example.com",
        tenantId: tenantA,
        tenantName: "Tenant A",
        isSuperAdmin: false,
        isOwner: false,
        permissions: ["customer_management"],
      } satisfies Actor,
      systemId: systemB,
      succeeds: false,
    },
    {
      name: "tenant owner updates a system in the owner's tenant",
      actor: {
        id: "owner-a",
        name: "Owner A",
        email: "owner-a@example.com",
        tenantId: tenantA,
        tenantName: "Tenant A",
        isSuperAdmin: false,
        isOwner: true,
        permissions: [],
      } satisfies Actor,
      systemId: systemA,
      succeeds: true,
    },
    {
      name: "tenant owner cannot update another tenant's system",
      actor: {
        id: "owner-a",
        name: "Owner A",
        email: "owner-a@example.com",
        tenantId: tenantA,
        tenantName: "Tenant A",
        isSuperAdmin: false,
        isOwner: true,
        permissions: [],
      } satisfies Actor,
      systemId: systemB,
      succeeds: false,
    },
  ])("$name", async ({ actor, systemId, succeeds }) => {
    const dependencies = dependenciesOf(harness.env, "http://localhost:8787");
    const operation = systemUpdate(dependencies, actor, systemId, updateInput);

    if (succeeds) {
      await expect(operation).resolves.toMatchObject({
        id: systemId,
        name: updateInput.name,
      });
    } else {
      await expect(operation).rejects.toBeInstanceOf(DomainError);
    }
  });
});
