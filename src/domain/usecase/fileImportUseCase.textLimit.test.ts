import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Dependencies } from "./dependencies";
import { fileImportCreate } from "./fileImportUseCase";

const owner: Actor = {
  id: "owner-a",
  name: "Owner A",
  email: "owner@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: true,
  permissions: ["user_role_management"],
};

function dependenciesFor() {
  const saveOrganizations = vi.fn();
  const saveUsers = vi.fn();
  const dependencies = {
    fileImports: {
      exists: vi.fn().mockResolvedValue(false),
      saveOrganizations,
      saveUsers,
    },
    organizations: { list: vi.fn().mockResolvedValue([]) },
    users: { findByEmail: vi.fn().mockResolvedValue(null) },
    now: () => new Date("2027-01-01T00:00:00Z"),
  } as unknown as Dependencies;
  return { dependencies, saveOrganizations, saveUsers };
}

function csvFile(text: string) {
  return {
    name: "import.csv",
    bytes: new TextEncoder().encode(text).buffer as ArrayBuffer,
  };
}

describe("CSV import length limits", () => {
  it.each([
    [
      "organization name over 200 characters",
      "organizations",
      `code,name\nORG-1,${"a".repeat(201)}\n`,
      "組織名は200文字以内で入力してください",
    ],
    [
      "organization code over 200 characters",
      "organizations",
      `code,name\n${"a".repeat(201)},Org\n`,
      "組織コードは200文字以内で入力してください",
    ],
    [
      "user email over 200 characters",
      "users",
      `email,name,organization_code\n${"a".repeat(190)}@example.com,Name,\n`,
      "メールアドレスは200文字以内で入力してください",
    ],
    [
      "user name over 200 characters",
      "users",
      `email,name,organization_code\nuser@example.com,${"a".repeat(201)},\n`,
      "氏名は200文字以内で入力してください",
    ],
  ] as const)(
    "rejects a row with %s and saves nothing",
    async (_label, kind, text, message) => {
      const { dependencies, saveOrganizations, saveUsers } = dependenciesFor();
      const error = await fileImportCreate(
        dependencies,
        owner,
        kind,
        csvFile(text),
      ).then(
        () => undefined,
        (rejected: unknown) => rejected,
      );
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
      expect(JSON.stringify(error)).toContain(message);
      expect(saveOrganizations).not.toHaveBeenCalled();
      expect(saveUsers).not.toHaveBeenCalled();
    },
  );
});
