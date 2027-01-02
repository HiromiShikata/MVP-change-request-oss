import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import type { Dependencies } from "./dependencies";
import { documentSetStopped } from "./documentUseCase";

const now = new Date("2026-12-31T23:59:59.000Z");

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

const viewer: Actor = { ...manager, permissions: [] };

const detail = { id: "document-a", stoppedAt: null } as unknown as Awaited<
  ReturnType<typeof documentSetStopped>
>;

function dependenciesWith(setStopped: ReturnType<typeof vi.fn>) {
  return {
    documents: { setStopped },
    now: () => now,
  } as unknown as Dependencies;
}

describe("documentSetStopped", () => {
  it.each([
    { stopped: true, label: "stops" },
    { stopped: false, label: "resumes" },
  ])(
    "$label a document with the target state, the actor and the current time",
    async ({ stopped }) => {
      const setStopped = vi.fn().mockResolvedValue(detail);

      const result = await documentSetStopped(
        dependenciesWith(setStopped),
        manager,
        "document-a",
        stopped,
      );

      expect(setStopped).toHaveBeenCalledWith(
        "tenant-a",
        "manager-a",
        "document-a",
        stopped,
        now.toISOString(),
      );
      expect(result).toBe(detail);
    },
  );

  it("rejects an actor without document management before touching the repository", async () => {
    const setStopped = vi.fn();

    const error = await documentSetStopped(
      dependenciesWith(setStopped),
      viewer,
      "document-a",
      true,
    ).then(
      () => undefined,
      (rejected: unknown) => rejected,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("forbidden");
    expect(setStopped).not.toHaveBeenCalled();
  });

  it("reports an unknown document as not found", async () => {
    const setStopped = vi.fn().mockResolvedValue(null);

    const error = await documentSetStopped(
      dependenciesWith(setStopped),
      manager,
      "missing",
      true,
    ).then(
      () => undefined,
      (rejected: unknown) => rejected,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("not_found");
  });
});
