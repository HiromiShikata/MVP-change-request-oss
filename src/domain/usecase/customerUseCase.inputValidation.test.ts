import { describe, expect, it, vi } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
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

const blankNames = ["", " ", "\t\n", "\u3000"];

function dependenciesWith(customerSystems: Record<string, unknown>) {
  return { customerSystems } as unknown as Dependencies;
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("customer name validation", () => {
  it("rejects a blank customer name as invalid input before saving", async () => {
    for (const name of blankNames) {
      const createCustomer = vi.fn();
      const error = await rejectionOf(
        customerCreate(dependenciesWith({ createCustomer }), owner, {
          name,
        }),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
      expect(createCustomer).not.toHaveBeenCalled();
    }
  });

  it("rejects a blank system name as invalid input before saving", async () => {
    for (const name of blankNames) {
      const createSystem = vi.fn();
      const error = await rejectionOf(
        systemCreate(
          dependenciesWith({
            customerAllowed: vi.fn(async () => true),
            createSystem,
          }),
          owner,
          "customer-a",
          { name, product: null, version: null },
        ),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
      expect(createSystem).not.toHaveBeenCalled();
    }
  });

  it("rejects a blank customer name on update as invalid input before saving", async () => {
    const updateCustomer = vi.fn();
    const error = await rejectionOf(
      customerUpdate(
        dependenciesWith({
          customerAllowed: vi.fn(async () => true),
          updateCustomer,
        }),
        owner,
        "customer-a",
        { name: " \t\n", status: "active" },
      ),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
    expect(updateCustomer).not.toHaveBeenCalled();
  });

  it("rejects a blank system name on update as invalid input before saving", async () => {
    const updateSystem = vi.fn();
    const error = await rejectionOf(
      systemUpdate(
        dependenciesWith({
          customerAllowed: vi.fn(async () => true),
          updateSystem,
        }),
        owner,
        "system-a",
        { name: " \t\n", product: null, version: null },
      ),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
    expect(updateSystem).not.toHaveBeenCalled();
  });

  it("accepts a valid customer name on update and saves it", async () => {
    const updatedCustomer = { id: "customer-a", name: "Customer A" };
    const updateCustomer = vi.fn(async () => updatedCustomer);
    const result = await customerUpdate(
      dependenciesWith({
        customerAllowed: vi.fn(async () => true),
        updateCustomer,
      }),
      owner,
      "customer-a",
      { name: "Customer A", status: "active" },
    );

    expect(result).toBe(updatedCustomer);
    expect(updateCustomer).toHaveBeenCalledWith(
      "tenant-a",
      "customer-a",
      "Customer A",
      "active",
    );
  });
});
