import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Role } from "../entity/role";
import type { Dependencies } from "./dependencies";
import { userInvite, userUpdate } from "./userUseCase";

const manager: Actor = {
  id: "manager-a",
  name: "Manager A",
  email: "manager-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: false,
  permissions: ["user_role_management", "document_management"],
};

function roleWithCustomers(id: string, customerIds: string[]): Role {
  return {
    id,
    name: id,
    fixed: 0,
    permissionCodes: ["document_management"],
    customerIds,
  };
}

function dependenciesWith(options: {
  roles: Role[];
  allowedCustomerIds: string[];
  unrestricted: boolean;
}) {
  const users = {
    viewableOrganizationIds: vi.fn(async () => []),
    findByEmail: vi.fn(async () => null),
    create: vi.fn(async () => {
      throw new Error("reached user create");
    }),
    findById: vi.fn(async () => ({
      id: manager.id,
      tenantId: manager.tenantId,
      email: manager.email,
      name: manager.name,
      passwordHash: "hash",
      status: "active",
      isSuperAdmin: false,
    })),
    organizationIds: vi.fn(async () => []),
    countActiveOwners: vi.fn(async () => 1),
    update: vi.fn(async () => {
      throw new Error("reached user update");
    }),
  };
  const customerSystems = {
    customerAllowed: vi.fn(
      async (_tenantId: string, _actorId: string, referenceId: string) =>
        options.allowedCustomerIds.includes(referenceId),
    ),
    unrestricted: vi.fn(async () => options.unrestricted),
  };
  const dependencies = {
    now: () => new Date("2027-01-01T00:00:00.000Z"),
    users,
    roles: {
      list: vi.fn(async () => options.roles),
      findByUserId: vi.fn(async () => []),
    },
    organizations: { list: vi.fn(async () => []) },
    customerSystems,
    mailer: { isAvailable: () => true, sendUserInvitation: vi.fn() },
    userInvitations: { replace: vi.fn() },
  } as unknown as Dependencies;
  return { dependencies, users, customerSystems };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

function invite(dependencies: Dependencies, roleIds: string[]) {
  return userInvite(dependencies, manager, {
    email: "new-user@example.com",
    name: "New User",
    roleIds,
    organizationIds: [],
  });
}

describe("user role grants are limited to the grantor's customer scope", () => {
  it("rejects inviting with a role for a customer the grantor cannot reach", async () => {
    const { dependencies, users, customerSystems } = dependenciesWith({
      roles: [roleWithCustomers("role-customer-b", ["customer-b"])],
      allowedCustomerIds: ["customer-a"],
      unrestricted: false,
    });

    const error = await rejectionOf(invite(dependencies, ["role-customer-b"]));

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("forbidden");
    expect(customerSystems.customerAllowed).toHaveBeenCalledWith(
      "tenant-a",
      manager.id,
      "customer-b",
      expect.any(Array),
    );
    expect(users.create).not.toHaveBeenCalled();
  });

  it("rejects inviting with an unrestricted role when the grantor is customer-restricted", async () => {
    const { dependencies, users } = dependenciesWith({
      roles: [roleWithCustomers("role-all-customers", [])],
      allowedCustomerIds: ["customer-a"],
      unrestricted: false,
    });

    const error = await rejectionOf(
      invite(dependencies, ["role-all-customers"]),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("forbidden");
    expect(users.create).not.toHaveBeenCalled();
  });

  it("allows inviting with a role for a customer the grantor can reach", async () => {
    const { dependencies, users } = dependenciesWith({
      roles: [roleWithCustomers("role-customer-a", ["customer-a"])],
      allowedCustomerIds: ["customer-a"],
      unrestricted: false,
    });

    const error = await rejectionOf(invite(dependencies, ["role-customer-a"]));

    expect(error).toEqual(new Error("reached user create"));
    expect(users.create).toHaveBeenCalledTimes(1);
  });

  it("allows inviting with an unrestricted role when the grantor is unrestricted", async () => {
    const { dependencies, users } = dependenciesWith({
      roles: [roleWithCustomers("role-all-customers", [])],
      allowedCustomerIds: [],
      unrestricted: true,
    });

    const error = await rejectionOf(
      invite(dependencies, ["role-all-customers"]),
    );

    expect(error).toEqual(new Error("reached user create"));
    expect(users.create).toHaveBeenCalledTimes(1);
  });

  it("rejects updating a user to add a role for a customer the grantor cannot reach", async () => {
    const { dependencies, users } = dependenciesWith({
      roles: [roleWithCustomers("role-customer-b", ["customer-b"])],
      allowedCustomerIds: ["customer-a"],
      unrestricted: false,
    });

    const error = await rejectionOf(
      userUpdate(dependencies, manager, manager.id, {
        name: manager.name,
        status: "active",
        roleIds: ["role-customer-b"],
        organizationIds: [],
        viewableOrganizationIds: [],
      }),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("forbidden");
    expect(users.update).not.toHaveBeenCalled();
  });
});
