import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import type { Dependencies } from "./dependencies";
import { tenantSettingsGet } from "./tenantUseCase";

const actor: Actor = {
  id: "user-a",
  name: "User A",
  email: "user-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: false,
  permissions: ["tenant_settings"],
};

const tenant = {
  id: "tenant-a",
  name: "Tenant A",
  aiModel: "model-a",
  monthlyUsageLimit: 100,
};

describe("tenantSettingsGet aiModelInUse", () => {
  it.each([
    { honorsRequestModel: true, expected: true },
    { honorsRequestModel: false, expected: false },
    { honorsRequestModel: undefined, expected: false },
  ])(
    "reports $expected when the drafting model honorsRequestModel is $honorsRequestModel",
    async ({ honorsRequestModel, expected }) => {
      const dependencies = {
        tenants: { findById: vi.fn().mockResolvedValue(tenant) },
        draftingModel: { honorsRequestModel },
      } as unknown as Dependencies;

      const settings = await tenantSettingsGet(dependencies, actor);

      expect(settings).toEqual({
        name: "Tenant A",
        aiModel: "model-a",
        monthlyUsageLimit: 100,
        aiModelInUse: expected,
      });
    },
  );
});
