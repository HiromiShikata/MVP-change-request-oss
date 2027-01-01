import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Dependencies } from "./dependencies";
import { tenantCreate } from "./tenantUseCase";
import { userInvite } from "./userUseCase";

const overLongEmail = `${"a".repeat(190)}@example.com`;
const message = "メールアドレスは200文字以内で入力してください";

const manager: Actor = {
  id: "manager-a",
  name: "Manager A",
  email: "manager-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: false,
  permissions: ["user_role_management"],
};
const superAdmin: Actor = { ...manager, isSuperAdmin: true, permissions: [] };

const dependencies = {
  mailer: { isAvailable: () => true },
  users: { findByEmail: vi.fn().mockResolvedValue(null) },
  roles: { findByIds: vi.fn().mockResolvedValue([]) },
} as unknown as Dependencies;

describe("email length limit", () => {
  it.each([
    [
      "user invite",
      () =>
        userInvite(dependencies, manager, {
          email: overLongEmail,
          name: "Invitee",
          roleIds: [],
          organizationIds: [],
        }),
    ],
    [
      "tenant owner email",
      () =>
        tenantCreate(dependencies, superAdmin, {
          name: "Tenant B",
          ownerName: "Owner B",
          ownerEmail: overLongEmail,
        }),
    ],
  ])(
    "rejects a 202-character %s address with a message naming the field and limit",
    async (_label, run) => {
      const error = await run().then(
        () => undefined,
        (rejected: unknown) => rejected,
      );
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
      expect((error as DomainError).message).toBe(message);
    },
  );
});
