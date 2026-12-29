import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { D1ChangeRequestRepository } from "@/adapter/repository/d1/d1ChangeRequestRepository";
import type { Actor } from "@/domain/entity/actor";
import { changeRequestList } from "@/domain/usecase/changeRequestUseCase";
import {
  assignRole,
  createTestHarness,
  grantScope,
  insertRole,
  insertTenant,
  insertUser,
  type TestHarness,
} from "@/test/harness";
import { dependenciesOf } from "@/worker/index";

const tenantId = "tenant-a";
const otherTenantId = "tenant-b";
const permissionCodes = [
  "change_request_intake",
  "draft_review",
  "estimate_management",
] as const;

const actor = (
  id: string,
  permissions: Actor["permissions"],
  isOwner = false,
): Actor => ({
  id,
  name: id,
  email: `${id}@example.test`,
  tenantId,
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner,
  permissions,
});

describe("D1 change request visibility", { timeout: 60000 }, () => {
  let harness: TestHarness;
  let repository: D1ChangeRequestRepository;

  beforeAll(async () => {
    harness = await createTestHarness();
    repository = new D1ChangeRequestRepository(harness.env.DB);
  }, 60000);

  beforeEach(async () => {
    await harness.reset();
    await insertTenant(harness.env.DB, tenantId);
    await insertTenant(harness.env.DB, otherTenantId);

    const users = [
      ["owner-a", "owner-role-a"],
      ["unrestricted-a", "unrestricted-role-a"],
      ["mixed-a", "unrestricted-role-b"],
      ["restricted-a", "restricted-role-a"],
    ] as const;
    for (const [userId, roleId] of users) {
      await insertUser(harness.env.DB, {
        id: userId,
        tenantId,
        email: `${userId}@example.test`,
        name: userId,
      });
      await insertRole(harness.env.DB, {
        id: roleId,
        tenantId,
        name: roleId,
        fixed: userId === "owner-a" ? 1 : 0,
      });
      await assignRole(harness.env.DB, userId, roleId);
    }
    for (const roleId of [
      "unrestricted-role-a",
      "unrestricted-role-b",
      "restricted-role-a",
    ]) {
      for (const permissionCode of permissionCodes)
        await grantScope(harness.env.DB, roleId, permissionCode);
    }
    await assignRole(harness.env.DB, "mixed-a", "restricted-role-a");
    await insertUser(harness.env.DB, {
      id: "none-a",
      tenantId,
      email: "none-a@example.test",
      name: "none-a",
    });
    await insertUser(harness.env.DB, {
      id: "other-owner-b",
      tenantId: otherTenantId,
      email: "other-owner-b@example.test",
      name: "other-owner-b",
    });
    await insertRole(harness.env.DB, {
      id: "other-owner-role-b",
      tenantId: otherTenantId,
      name: "Owner",
      fixed: 1,
    });
    await assignRole(harness.env.DB, "other-owner-b", "other-owner-role-b");

    const now = new Date().toISOString();
    await harness.env.DB.prepare(
      "INSERT INTO customers(id,tenant_id,name,status,created_at) VALUES(?,?,?,?,?),(?,?,?,?,?)",
    )
      .bind(
        "customer-a",
        tenantId,
        "Customer A",
        "active",
        now,
        "customer-b",
        tenantId,
        "Customer B",
        "active",
        now,
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO customer_systems(id,customer_id,tenant_id,name,product,version) VALUES(?,?,?,?,?,?),(?,?,?,?,?,?)",
    )
      .bind(
        "system-a",
        "customer-a",
        tenantId,
        "System A",
        null,
        null,
        "system-b",
        "customer-b",
        tenantId,
        "System B",
        null,
        null,
      )
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO role_customers(id,role_id,customer_id) VALUES(?,?,?)",
    )
      .bind("restricted-customer-a", "restricted-role-a", "customer-a")
      .run();
    await harness.env.DB.prepare(
      "INSERT INTO change_requests(id,tenant_id,customer_system_id,assigned_user_id,title,body,received_on,status,created_at) VALUES(?,?,?,?,?,?,?,?,?),(?,?,?,?,?,?,?,?,?),(?,?,?,?,?,?,?,?,?)",
    )
      .bind(
        "request-no-system",
        tenantId,
        null,
        null,
        "No system",
        "body",
        "2026-12-29",
        "received",
        now,
        "request-customer-a",
        tenantId,
        "system-a",
        null,
        "Customer A",
        "body",
        "2026-12-29",
        "received",
        now,
        "request-customer-b",
        tenantId,
        "system-b",
        null,
        "Customer B",
        "body",
        "2026-12-29",
        "received",
        now,
      )
      .run();
  }, 60000);

  it("applies the permission and customer rules to unlinked requests", async () => {
    const expected = new Map([
      ["owner-a", true],
      ["unrestricted-a", true],
      ["mixed-a", false],
      ["restricted-a", false],
      ["none-a", true],
    ]);
    for (const [userId, visible] of expected) {
      await expect(
        repository.changeRequestVisible(tenantId, userId, "request-no-system"),
      ).resolves.toBe(visible);
    }
    await expect(
      repository.changeRequestVisible(
        otherTenantId,
        "unrestricted-a",
        "request-no-system",
      ),
    ).resolves.toBe(false);

    const dependencies = dependenciesOf(harness.env, "http://localhost");
    await expect(
      changeRequestList(dependencies, actor("owner-a", [], true)),
    ).resolves.toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({ id: "request-no-system" }),
      ]),
    });
    for (const userId of ["unrestricted-a"]) {
      await expect(
        changeRequestList(dependencies, actor(userId, [...permissionCodes])),
      ).resolves.toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({ id: "request-no-system" }),
        ]),
      });
    }
    await expect(
      changeRequestList(
        dependencies,
        actor("restricted-a", [...permissionCodes]),
      ),
    ).resolves.toMatchObject({
      items: expect.not.arrayContaining([
        expect.objectContaining({ id: "request-no-system" }),
      ]),
    });
    await expect(
      changeRequestList(dependencies, actor("none-a", [])),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("keeps customer-linked visibility scoped to the permitted customer", async () => {
    const cases = [
      ["owner-a", true, true],
      ["unrestricted-a", true, true],
      ["mixed-a", true, true],
      ["restricted-a", true, false],
      ["none-a", false, false],
    ] as const;
    for (const [userId, customerA, customerB] of cases) {
      expect(
        await repository.changeRequestVisible(
          tenantId,
          userId,
          "request-customer-a",
        ),
      ).toBe(customerA);
      expect(
        await repository.changeRequestVisible(
          tenantId,
          userId,
          "request-customer-b",
        ),
      ).toBe(customerB);
      expect(
        await repository.changeRequestVisible(
          otherTenantId,
          userId,
          "request-customer-a",
        ),
      ).toBe(false);
    }

    for (const tenantIdArgument of [tenantId, otherTenantId]) {
      for (const requestId of [
        "request-no-system",
        "request-customer-a",
        "request-customer-b",
      ]) {
        await expect(
          repository.changeRequestVisible(
            tenantIdArgument,
            "other-owner-b",
            requestId,
          ),
        ).resolves.toBe(false);
      }
    }
  });
});
