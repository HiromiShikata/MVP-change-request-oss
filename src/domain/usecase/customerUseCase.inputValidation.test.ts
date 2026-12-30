import { describe, expect, it, vi } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import { customerCreate, systemCreate } from "./customerUseCase";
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
});
