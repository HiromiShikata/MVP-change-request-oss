import { describe, expect, it } from "vitest";

import type { Actor } from "@/domain/entity/actor";
import { DomainError } from "@/domain/entity/domainError";
import type { DocumentKind } from "./adapter-interface/draftingModel";
import type { Dependencies } from "./dependencies";
import { documentCreate } from "./documentUseCase";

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

// The use case must reject an unknown kind before it touches any repository.
const dependencies = {} as Dependencies;

describe("document kind validation", () => {
  it("rejects a missing or unknown kind as invalid input", async () => {
    const kinds = ["", "unknown"] as DocumentKind[];
    for (const kind of kinds) {
      const error = await documentCreate(dependencies, owner, {
        bytes: new TextEncoder().encode("# Spec\nbody"),
        fileName: "spec.md",
        title: "Spec",
        kind,
        sourceUrl: null,
        customerSystemIds: [],
      }).then(
        () => undefined,
        (rejected: unknown) => rejected,
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
    }
  });
});
