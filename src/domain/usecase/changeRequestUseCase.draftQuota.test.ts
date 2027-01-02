import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import { DomainError } from "../entity/domainError";
import {
  changeRequestCreate,
  changeRequestDraftRequest,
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

const createInput = {
  title: "Request",
  body: "Body",
  receivedOn: "2027-01-02",
  customerSystemId: null,
  assignedUserId: null,
};

function dependenciesWith(options: {
  admitted: boolean;
  queueFails: boolean;
  status?: string;
}) {
  const changeRequests = {
    changeRequestMonthlyDraftRequests: vi.fn(async () => 0),
    changeRequestCreate: vi.fn(async () => undefined),
    changeRequestAddHistory: vi.fn(async () => undefined),
    changeRequestUpdateStatus: vi.fn(async () => undefined),
    changeRequestVisible: vi.fn(async () => true),
    changeRequestCreateWithDraftQuota: vi.fn(async () => options.admitted),
    changeRequestRestartDraftWithinQuota: vi.fn(async () => options.admitted),
    changeRequestReleaseDraftQuota: vi.fn(async () => undefined),
    changeRequestGet: vi.fn(async () => ({
      id: "request-a",
      status: options.status ?? "draft_failed",
    })),
  };
  const draftQueue = {
    send: vi.fn(async () => {
      if (options.queueFails) throw new Error("queue unavailable");
    }),
  };
  const dependencies = {
    tenants: {
      findById: vi.fn(async () => ({
        id: "tenant-a",
        monthlyUsageLimit: 3,
      })),
    },
    changeRequests,
    draftQueue,
    now: () => new Date("2027-01-02T09:00:00.000Z"),
  } as unknown as Dependencies;
  return { dependencies, changeRequests, draftQueue };
}

describe("change request draft quota wiring", () => {
  it("refuses creation with a conflict when no monthly slot is left", async () => {
    const { dependencies, changeRequests, draftQueue } = dependenciesWith({
      admitted: false,
      queueFails: false,
    });

    const error = await changeRequestCreate(
      dependencies,
      owner,
      createInput,
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("conflict");
    expect(draftQueue.send).not.toHaveBeenCalled();
    expect(
      changeRequests.changeRequestCreateWithDraftQuota,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "tenant-a" }),
      expect.any(String),
      expect.objectContaining({
        tenantId: "tenant-a",
        limit: 3,
        monthStart: "2027-01-01T00:00:00.000Z",
      }),
    );
  });

  it("releases the reserved slot when the draft cannot be queued", async () => {
    const { dependencies, changeRequests } = dependenciesWith({
      admitted: true,
      queueFails: true,
    });

    await changeRequestCreate(dependencies, owner, createInput);

    const reservation = changeRequests.changeRequestCreateWithDraftQuota.mock
      .calls[0]?.[2] as { draftRequestedHistoryId: string };
    const requestId = changeRequests.changeRequestCreateWithDraftQuota.mock
      .calls[0]?.[0] as { id: string };
    expect(changeRequests.changeRequestReleaseDraftQuota).toHaveBeenCalledWith(
      "tenant-a",
      requestId.id,
      reservation.draftRequestedHistoryId,
    );
  });

  it("refuses a retry with a conflict when no monthly slot is left", async () => {
    const { dependencies, changeRequests, draftQueue } = dependenciesWith({
      admitted: false,
      queueFails: false,
    });

    const error = await changeRequestDraftRequest(
      dependencies,
      owner,
      "request-a",
    ).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).kind).toBe("conflict");
    expect(
      changeRequests.changeRequestRestartDraftWithinQuota,
    ).toHaveBeenCalledWith(
      "tenant-a",
      "request-a",
      expect.objectContaining({ limit: 3 }),
    );
    expect(draftQueue.send).not.toHaveBeenCalled();
  });
});
