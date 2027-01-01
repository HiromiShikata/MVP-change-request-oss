import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  customerCreate,
  customerUpdate,
  systemCreate,
  systemUpdate,
} from "./customerUseCase";
import type { Dependencies } from "./dependencies";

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

const lengthCases = [
  { value: "a".repeat(200), accepted: true },
  { value: "a".repeat(201), accepted: false },
  { value: "あ".repeat(200), accepted: true },
  { value: "あ".repeat(201), accepted: false },
];

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("customer and system text length limits", () => {
  it("rejects a customer name over 200 characters before saving", async () => {
    for (const { value, accepted } of lengthCases) {
      const createCustomer = vi.fn(async () => ({ id: "customer-a" }));
      const error = await rejectionOf(
        customerCreate(
          { customerSystems: { createCustomer } } as unknown as Dependencies,
          owner,
          { name: value },
        ),
      );
      if (accepted) {
        expect(error).toBeUndefined();
        expect(createCustomer).toHaveBeenCalledTimes(1);
      } else {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).kind).toBe("invalid");
        expect(createCustomer).not.toHaveBeenCalled();
      }
    }
  });

  it("rejects a customer name over 200 characters on update before saving", async () => {
    for (const { value, accepted } of lengthCases) {
      const updateCustomer = vi.fn(async () => ({ id: "customer-a" }));
      const error = await rejectionOf(
        customerUpdate(
          {
            customerSystems: {
              customerAllowed: vi.fn(async () => true),
              updateCustomer,
            },
          } as unknown as Dependencies,
          owner,
          "customer-a",
          { name: value, status: "active" },
        ),
      );
      if (!accepted) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).kind).toBe("invalid");
      }
      expect(updateCustomer).toHaveBeenCalledTimes(accepted ? 1 : 0);
    }
  });

  it("rejects system name, product, and version over 200 characters before saving", async () => {
    const tooLong = "a".repeat(201);
    const inputs = [
      { name: tooLong, product: null, version: null },
      { name: "System", product: tooLong, version: null },
      { name: "System", product: null, version: tooLong },
    ];
    for (const input of inputs) {
      const createSystem = vi.fn(async () => ({ id: "system-a" }));
      const updateSystem = vi.fn(async () => ({ id: "system-a" }));
      const dependencies = {
        customerSystems: {
          customerAllowed: vi.fn(async () => true),
          createSystem,
          updateSystem,
        },
      } as unknown as Dependencies;
      const createError = await rejectionOf(
        systemCreate(dependencies, owner, "customer-a", input),
      );
      const updateError = await rejectionOf(
        systemUpdate(dependencies, owner, "system-a", input),
      );
      expect((createError as DomainError).kind).toBe("invalid");
      expect((updateError as DomainError).kind).toBe("invalid");
      expect(createSystem).not.toHaveBeenCalled();
      expect(updateSystem).not.toHaveBeenCalled();
    }
  });
});
