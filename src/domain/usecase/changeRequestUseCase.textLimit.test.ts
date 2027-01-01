import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  changeRequestCreate,
  changeRequestEditItem,
} from "./changeRequestUseCase";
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

function dependenciesWith(changeRequests: Record<string, unknown>) {
  return { changeRequests } as unknown as Dependencies;
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("change request text length limits", () => {
  it("rejects a title over 200 characters before saving", async () => {
    const changeRequestCreateSave = vi.fn();
    const error = await rejectionOf(
      changeRequestCreate(
        dependenciesWith({ changeRequestCreate: changeRequestCreateSave }),
        owner,
        {
          title: "a".repeat(201),
          body: "Body",
          receivedOn: "2026-12-01",
          customerSystemId: null,
          assignedUserId: null,
        },
      ),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("invalid");
    expect(changeRequestCreateSave).not.toHaveBeenCalled();
  });

  it("rejects a body over 50000 characters before saving", async () => {
    const changeRequestCreateSave = vi.fn();
    for (const body of ["a".repeat(50001), "あ".repeat(50001)]) {
      const error = await rejectionOf(
        changeRequestCreate(
          dependenciesWith({ changeRequestCreate: changeRequestCreateSave }),
          owner,
          {
            title: "Title",
            body,
            receivedOn: "2026-12-01",
            customerSystemId: null,
            assignedUserId: null,
          },
        ),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
    }
    expect(changeRequestCreateSave).not.toHaveBeenCalled();
  });

  it("rejects an item body over 50000 characters before saving", async () => {
    const changeRequestUpdateItemContent = vi.fn();
    for (const content of ["a".repeat(50001), "あ".repeat(50001)]) {
      const error = await rejectionOf(
        changeRequestEditItem(
          dependenciesWith({ changeRequestUpdateItemContent }),
          owner,
          "request-a",
          "item-a",
          content,
        ),
      );

      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).kind).toBe("invalid");
    }
    expect(changeRequestUpdateItemContent).not.toHaveBeenCalled();
  });
});
