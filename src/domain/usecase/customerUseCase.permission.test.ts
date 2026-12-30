import { describe, expect, it, vi } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import { customerCreate } from "./customerUseCase";
import type { Dependencies } from "./dependencies";

const tenantId = "tenant-a";
const name = "Customer A";
const owner: Actor = {
  id: "owner-a",
  name: "Owner A",
  email: "owner-a@example.com",
  tenantId,
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: true,
  permissions: [],
};

function dependenciesWith(customerSystems: Record<string, unknown>) {
  return { customerSystems } as unknown as Dependencies;
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("customer registration permission", () => {
  it("allows customer management permission and refuses other actors", async () => {
    const cases: Array<{
      name: string;
      actor: Actor;
      expected: "allowed" | "forbidden";
    }> = [
      { name: "owner", actor: owner, expected: "allowed" },
      {
        name: "non-owner with customer_management",
        actor: {
          ...owner,
          id: "customer-manager-a",
          isOwner: false,
          permissions: ["customer_management"],
        },
        expected: "allowed",
      },
      {
        name: "non-owner with no permissions",
        actor: {
          ...owner,
          id: "no-permissions-a",
          isOwner: false,
          permissions: [],
        },
        expected: "forbidden",
      },
      {
        name: "non-owner with document_management only",
        actor: {
          ...owner,
          id: "document-manager-a",
          isOwner: false,
          permissions: ["document_management"],
        },
        expected: "forbidden",
      },
    ];

    for (const testCase of cases) {
      const createCustomer = vi.fn(async () => ({ id: "customer-a" }));
      const promise = customerCreate(
        dependenciesWith({ createCustomer }),
        testCase.actor,
        { name },
      );

      if (testCase.expected === "allowed") {
        await expect(promise).resolves.toBeDefined();
        expect(createCustomer).toHaveBeenCalledOnce();
        expect(createCustomer).toHaveBeenCalledWith(tenantId, name, "active");
      } else {
        const error = await rejectionOf(promise);
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).kind).toBe("forbidden");
        expect(createCustomer).not.toHaveBeenCalled();
      }
    }
  });
});
