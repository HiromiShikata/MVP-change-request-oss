import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Dependencies } from "./dependencies";
import { organizationCreate } from "./organizationUseCase";
import { profileUpdate } from "./profileUseCase";
import { roleCreate } from "./roleUseCase";
import { tenantCreate, tenantSettingsUpdate } from "./tenantUseCase";
import { userInvitationAccept } from "./userInvitationUseCase";
import { userInvite, userUpdate } from "./userUseCase";

const owner: Actor = {
  id: "owner-a",
  name: "Owner A",
  email: "owner-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

const superAdmin: Actor = {
  ...owner,
  tenantId: null,
  tenantName: null,
  isSuperAdmin: true,
  isOwner: false,
};

const tooLong = "a".repeat(201);

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

function rejectedAsInvalid(error: unknown): void {
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).kind).toBe("invalid");
}

const mailer = { isAvailable: () => true, send: vi.fn(async () => undefined) };

describe("name length limits for organizations, roles, users, profiles, and tenants", () => {
  it("rejects over-long organization names and codes before saving", async () => {
    const saveOrganization = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      organizations: { findByCode: vi.fn(), create: saveOrganization },
    } as unknown as Dependencies;
    for (const input of [
      { name: tooLong, code: "ORG-1" },
      { name: "Organization", code: tooLong },
    ]) {
      rejectedAsInvalid(
        await rejectionOf(organizationCreate(dependencies, owner, input)),
      );
    }
    expect(saveOrganization).not.toHaveBeenCalled();
  });

  it("rejects over-long role names before saving", async () => {
    const saveRole = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      roles: { findByName: vi.fn(), create: saveRole },
    } as unknown as Dependencies;
    rejectedAsInvalid(
      await rejectionOf(
        roleCreate(dependencies, owner, {
          name: tooLong,
          permissionCodes: [],
          customerIds: [],
        }),
      ),
    );
    expect(saveRole).not.toHaveBeenCalled();
  });

  it("rejects over-long user names on invite before saving", async () => {
    const saveUser = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      mailer,
      users: { findByEmail: vi.fn(), create: saveUser },
    } as unknown as Dependencies;
    rejectedAsInvalid(
      await rejectionOf(
        userInvite(dependencies, owner, {
          email: "invitee@example.com",
          name: tooLong,
          roleIds: [],
          organizationIds: [],
        }),
      ),
    );
    expect(saveUser).not.toHaveBeenCalled();
  });

  it("rejects over-long user names on update before saving", async () => {
    const updateUser = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      users: {
        findById: vi.fn(async () => ({
          id: "user-b",
          tenantId: "tenant-a",
          passwordHash: "hash",
          status: "active",
        })),
        update: updateUser,
      },
    } as unknown as Dependencies;
    const error = await rejectionOf(
      userUpdate(dependencies, owner, "user-b", {
        name: tooLong,
        status: "active",
        roleIds: [],
        organizationIds: [],
        viewableOrganizationIds: [],
      }),
    );
    rejectedAsInvalid(error);
    expect((error as DomainError).message).toBe(
      "氏名は200文字以内で入力してください",
    );
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("rejects over-long profile names before saving", async () => {
    const updateName = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      users: { updateName },
    } as unknown as Dependencies;
    rejectedAsInvalid(
      await rejectionOf(profileUpdate(dependencies, owner, tooLong)),
    );
    expect(updateName).not.toHaveBeenCalled();
  });

  it("rejects over-long tenant names and owner names before saving", async () => {
    const createTenant = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      mailer,
      users: { findByEmail: vi.fn() },
      tenants: { create: createTenant },
    } as unknown as Dependencies;
    for (const input of [
      { name: tooLong, ownerName: "Owner", ownerEmail: "owner@example.com" },
      { name: "Tenant", ownerName: tooLong, ownerEmail: "owner@example.com" },
    ]) {
      rejectedAsInvalid(
        await rejectionOf(tenantCreate(dependencies, superAdmin, input)),
      );
    }
    expect(createTenant).not.toHaveBeenCalled();
  });

  it("rejects an over-long tenant name on settings update before saving", async () => {
    const updateSettings = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      tenants: { updateSettings },
    } as unknown as Dependencies;
    rejectedAsInvalid(
      await rejectionOf(
        tenantSettingsUpdate(dependencies, owner, {
          name: tooLong,
          aiModel: null,
          monthlyUsageLimit: null,
        } as never),
      ),
    );
    expect(updateSettings).not.toHaveBeenCalled();
  });
  it("rejects an over-long AI model name on settings update before saving", async () => {
    const updateSettings = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      tenants: { updateSettings },
    } as unknown as Dependencies;
    rejectedAsInvalid(
      await rejectionOf(
        tenantSettingsUpdate(dependencies, owner, {
          name: "Tenant A",
          aiModel: tooLong,
          monthlyUsageLimit: null,
        } as never),
      ),
    );
    expect(updateSettings).not.toHaveBeenCalled();
  });
  it("rejects over-long names on invitation acceptance before saving", async () => {
    const acceptInvitation = vi.fn();
    const dependencies = {
      now: () => new Date(0),
      userInvitations: {
        findPending: vi.fn(async () => ({
          id: "invitation-a",
          tenantId: "tenant-a",
          email: "invitee@example.com",
          name: "Invitee",
        })),
        accept: acceptInvitation,
      },
    } as unknown as Dependencies;
    rejectedAsInvalid(
      await rejectionOf(
        userInvitationAccept(dependencies, "token-a", {
          name: tooLong,
          password: "Password-123",
          agreedToPrivacyPolicy: true,
        }),
      ),
    );
    expect(acceptInvitation).not.toHaveBeenCalled();
  });
});
