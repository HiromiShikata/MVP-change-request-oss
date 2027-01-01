import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import { changeRequestAddItem } from "./changeRequestUseCase";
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

const reviewer: Actor = {
  ...owner,
  id: "reviewer-a",
  isOwner: false,
  permissions: ["draft_review"],
};

const requestId = "request-a";

function request(status: string) {
  return {
    id: requestId,
    tenantId: "tenant-a",
    status,
    customerSystemId: null,
    items: [],
  };
}

function repositoryWith(
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, ReturnType<typeof vi.fn>> {
  return {
    changeRequestVisible: vi.fn(async () => true),
    changeRequestGet: vi.fn(async () => request("reviewing")),
    changeRequestAddItem: vi.fn(async (_tenant, _id, value) => ({
      id: "item-a",
      ...value,
      origin: "manual",
      reviewStatus: "unreviewed",
      effortDays: null,
      sections: [],
    })),
    changeRequestUpdateStatus: vi.fn(async () => undefined),
    changeRequestAddHistory: vi.fn(async () => undefined),
    ...overrides,
  } as Record<string, ReturnType<typeof vi.fn>>;
}

function dependenciesWith(changeRequests: Record<string, unknown>) {
  return { changeRequests } as unknown as Dependencies;
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("changeRequestAddItem", () => {
  it.each([
    ["an actor without draft_review", { ...reviewer, permissions: [] }],
    [
      "an intake-only actor",
      {
        ...reviewer,
        permissions: ["change_request_intake"] as Actor["permissions"],
      },
    ],
  ])("rejects %s with forbidden and saves nothing", async (_name, actor) => {
    const repository = repositoryWith();
    const error = await rejectionOf(
      changeRequestAddItem(dependenciesWith(repository), actor, requestId, {
        category: "requirement",
        content: "Requirement",
      }),
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("forbidden");
    expect(repository.changeRequestAddItem).not.toHaveBeenCalled();
  });

  it("answers not_found for a request outside the actor's customer scope", async () => {
    const repository = repositoryWith({
      changeRequestVisible: vi.fn(async () => false),
    });
    const error = await rejectionOf(
      changeRequestAddItem(dependenciesWith(repository), reviewer, requestId, {
        category: "requirement",
        content: "Requirement",
      }),
    );

    expect((error as DomainError).kind).toBe("not_found");
    expect(repository.changeRequestAddItem).not.toHaveBeenCalled();
  });

  it("answers not_found when the request is not in the actor's tenant", async () => {
    const repository = repositoryWith({
      changeRequestGet: vi.fn(async () => null),
    });
    for (const actor of [owner, reviewer]) {
      const error = await rejectionOf(
        changeRequestAddItem(dependenciesWith(repository), actor, requestId, {
          category: "requirement",
          content: "Requirement",
        }),
      );

      expect((error as DomainError).kind).toBe("not_found");
    }
    expect(repository.changeRequestAddItem).not.toHaveBeenCalled();
  });

  it.each([
    ["a category the draft creates", "estimate", "Requirement"],
    ["an unknown category", "other", "Requirement"],
    ["blank content", "requirement", "   "],
    ["content over 50000 characters", "requirement", "あ".repeat(50001)],
  ])(
    "rejects %s as invalid and saves nothing",
    async (_name, category, content) => {
      const repository = repositoryWith();
      const error = await rejectionOf(
        changeRequestAddItem(dependenciesWith(repository), owner, requestId, {
          category,
          content,
        }),
      );

      expect((error as DomainError).kind).toBe("invalid");
      expect(repository.changeRequestAddItem).not.toHaveBeenCalled();
    },
  );

  it("rejects adding while the draft is being created", async () => {
    const repository = repositoryWith({
      changeRequestGet: vi.fn(async () => request("drafting")),
    });
    const error = await rejectionOf(
      changeRequestAddItem(dependenciesWith(repository), owner, requestId, {
        category: "requirement",
        content: "Requirement",
      }),
    );

    expect((error as DomainError).kind).toBe("conflict");
    expect(repository.changeRequestAddItem).not.toHaveBeenCalled();
  });

  it.each([
    ["requirement", "a".repeat(50000)],
    ["affected_scope", "あ".repeat(50000)],
    ["test_viewpoint", "Checks"],
  ])(
    "saves a %s item with content of %s characters, marks the request reviewing and records the history",
    async (category, content) => {
      const repository = repositoryWith();
      const item = await changeRequestAddItem(
        dependenciesWith(repository),
        owner,
        requestId,
        { category, content },
      );

      expect(repository.changeRequestVisible).not.toHaveBeenCalled();
      expect(repository.changeRequestAddItem).toHaveBeenCalledWith(
        "tenant-a",
        requestId,
        { category, content },
      );
      expect(repository.changeRequestUpdateStatus).toHaveBeenCalledWith(
        "tenant-a",
        requestId,
        "reviewing",
      );
      expect(repository.changeRequestAddHistory).toHaveBeenCalledWith(
        "tenant-a",
        requestId,
        owner.id,
        "item_added",
      );
      expect(item.origin).toBe("manual");
    },
  );

  it("keeps a failed draft failed, so that it can still be drafted again", async () => {
    const repository = repositoryWith({
      changeRequestGet: vi.fn(async () => request("draft_failed")),
    });
    await changeRequestAddItem(dependenciesWith(repository), owner, requestId, {
      category: "requirement",
      content: "Requirement",
    });

    expect(repository.changeRequestAddItem).toHaveBeenCalledTimes(1);
    expect(repository.changeRequestUpdateStatus).not.toHaveBeenCalled();
    expect(repository.changeRequestAddHistory).toHaveBeenCalledWith(
      "tenant-a",
      requestId,
      owner.id,
      "item_added",
    );
  });

  it("checks the customer scope for a reviewer before saving", async () => {
    const repository = repositoryWith();
    await changeRequestAddItem(
      dependenciesWith(repository),
      reviewer,
      requestId,
      { category: "test_viewpoint", content: "Checks" },
    );

    expect(repository.changeRequestVisible).toHaveBeenCalledWith(
      "tenant-a",
      reviewer.id,
      requestId,
    );
    expect(repository.changeRequestAddItem).toHaveBeenCalledTimes(1);
  });
});
