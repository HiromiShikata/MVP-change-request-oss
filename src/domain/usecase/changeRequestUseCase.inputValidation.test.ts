import { describe, expect, it } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import { changeRequestCreate } from "./changeRequestUseCase";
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

// The use case must reject these before it touches any repository.
const dependencies = {} as Dependencies;

describe("change request receivedOn validation", () => {
  it("rejects dates that do not exist in the calendar as invalid input", async () => {
    const receivedOnValues = [
      "2026-02-31",
      "2026-04-31",
      "2026-13-45",
      "2026-00-10",
      "2026-02-29",
    ];
    for (const receivedOn of receivedOnValues) {
      const error = await changeRequestCreate(dependencies, owner, {
        title: "Title",
        body: "Body",
        receivedOn,
        customerSystemId: null,
        assignedUserId: null,
      }).then(
        () => undefined,
        (rejected: unknown) => rejected,
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
    }
  });
});
