import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Dependencies } from "./dependencies";
import { documentCreate } from "./documentUseCase";

const manager: Actor = {
  id: "manager-a",
  name: "Manager A",
  email: "manager-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: false,
  permissions: ["document_management"],
};

describe("document title length limit", () => {
  it("rejects a title over 200 characters before reading or saving the file", async () => {
    const createDocument = vi.fn();
    const documentByHash = vi.fn();
    const error = await documentCreate(
      {
        documents: { createDocument, documentByHash },
        customerSystems: { customerAllowed: vi.fn(), unrestricted: vi.fn() },
      } as unknown as Dependencies,
      manager,
      {
        bytes: new TextEncoder().encode("# Spec"),
        fileName: "spec.md",
        title: "a".repeat(201),
        kind: "specification",
        sourceUrl: null,
        customerSystemIds: [],
      },
    ).then(
      () => undefined,
      (rejected: unknown) => rejected,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
    expect(documentByHash).not.toHaveBeenCalled();
    expect(createDocument).not.toHaveBeenCalled();
  });

  it("rejects a source URL over 200 characters before reading or saving the file", async () => {
    const createDocument = vi.fn();
    const documentByHash = vi.fn();
    const error = await documentCreate(
      {
        documents: { createDocument, documentByHash },
        customerSystems: { customerAllowed: vi.fn(), unrestricted: vi.fn() },
      } as unknown as Dependencies,
      manager,
      {
        bytes: new TextEncoder().encode("# Spec"),
        fileName: "spec.md",
        title: "Spec",
        kind: "specification",
        sourceUrl: `https://example.com/${"a".repeat(201 - "https://example.com/".length)}`,
        customerSystemIds: [],
      },
    ).then(
      () => undefined,
      (rejected: unknown) => rejected,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
    expect(documentByHash).not.toHaveBeenCalled();
    expect(createDocument).not.toHaveBeenCalled();
  });
});
