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

function dependenciesFor(create = vi.fn()) {
  const put = vi.fn();
  const dependencies = {
    documents: {
      findByHash: vi.fn().mockResolvedValue(null),
      create,
    },
    files: { put },
    customerSystems: {
      customerAllowed: vi.fn(),
      unrestricted: vi.fn().mockResolvedValue(true),
    },
    now: () => new Date("2027-01-01T00:00:00Z"),
  } as unknown as Dependencies;
  return { dependencies, create, put };
}

function input(body: string) {
  return {
    bytes: new TextEncoder().encode(body),
    fileName: "spec.md",
    title: "Spec",
    kind: "specification" as const,
    sourceUrl: null,
    customerSystemIds: [],
  };
}

describe("document body length limit", () => {
  it("accepts a document whose extracted text is exactly 50,000 characters", async () => {
    const { dependencies, create, put } = dependenciesFor(
      vi.fn().mockResolvedValue({ id: "doc-a" }),
    );
    await documentCreate(dependencies, manager, input("あ".repeat(50000)));
    expect(put).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("rejects a document whose extracted text is 50,001 characters before saving it", async () => {
    const { dependencies, create, put } = dependenciesFor();
    const error = await documentCreate(
      dependencies,
      manager,
      input("あ".repeat(50001)),
    ).then(
      () => undefined,
      (rejected: unknown) => rejected,
    );
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
    expect((error as DomainError).message).toBe(
      "資料の本文は50000文字以内で入力してください",
    );
    expect(put).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
