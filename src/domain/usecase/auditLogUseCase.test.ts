import { describe, expect, it } from "vitest";
import type { AuditLog } from "@/domain/entity/auditLog";
import { DomainError } from "@/domain/entity/domainError";
import { totpCodeAt, totpTimeStepAt } from "@/domain/entity/totp";
import { auditLogAppend, auditLogList } from "@/domain/usecase/auditLogUseCase";
import {
  createTwoFactorTestHarness,
  type TestUser,
  type TwoFactorTestHarness,
} from "@/domain/usecase/twoFactorTestDoubles";
import {
  sessionCompleteTwoFactor,
  sessionCreateWithTwoFactor,
  twoFactorCredentialSetupConfirm,
  twoFactorCredentialSetupStart,
} from "@/domain/usecase/twoFactorUseCase";

const PASSWORD = "correct horse battery staple";
const ownerA: TestUser = {
  id: "user-owner-a",
  tenantId: "tenant-a",
  email: "owner-a@example.com",
  name: "Owner A",
  password: PASSWORD,
  status: "active",
  isOwner: true,
  isSuperAdmin: false,
};
const memberA: TestUser = {
  ...ownerA,
  id: "user-member-a",
  email: "member-a@example.com",
  name: "Member A",
  isOwner: false,
};
const ownerB: TestUser = {
  ...ownerA,
  id: "user-owner-b",
  tenantId: "tenant-b",
  email: "owner-b@example.com",
  name: "Owner B",
};

function logRow(overrides: Partial<AuditLog>): AuditLog {
  return {
    id: "log",
    tenantId: "tenant-a",
    actorUserId: ownerA.id,
    operation: "customer.create",
    objectType: "Customer",
    objectId: "customer-1",
    outcome: "succeeded",
    occurredAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

async function seedRows(
  harness: TwoFactorTestHarness,
  rows: AuditLog[],
): Promise<void> {
  for (const row of rows) {
    await harness.auditLogs.append(row);
  }
}

const SEEDED_ROWS: AuditLog[] = [
  logRow({
    id: "1",
    occurredAt: "2026-12-01T00:00:00.000Z",
    actorUserId: ownerA.id,
    operation: "customer.create",
  }),
  logRow({
    id: "2",
    occurredAt: "2026-12-05T00:00:00.000Z",
    actorUserId: memberA.id,
    operation: "customer.update",
  }),
  logRow({
    id: "3",
    occurredAt: "2026-12-10T00:00:00.000Z",
    actorUserId: memberA.id,
    operation: "customer.create",
  }),
  logRow({
    id: "4",
    occurredAt: "2026-12-10T00:00:00.000Z",
    tenantId: "tenant-b",
    actorUserId: ownerB.id,
    operation: "customer.create",
  }),
];

describe("auditLogList", () => {
  it("lists only the reader's own tenant, by period, user and operation", async () => {
    const harness = await createTwoFactorTestHarness([ownerA, memberA, ownerB]);
    await seedRows(harness, SEEDED_ROWS);
    const table: {
      label: string;
      input: {
        fromUtc: string;
        toUtc: string;
        userId: string | null;
        operation: AuditLog["operation"] | null;
      };
      expectedIds: string[];
    }[] = [
      {
        label: "whole period, all users, all operations, own tenant only",
        input: {
          fromUtc: "2026-01-01T00:00:00.000Z",
          toUtc: "2027-01-01T00:00:00.000Z",
          userId: null,
          operation: null,
        },
        expectedIds: ["1", "2", "3"],
      },
      {
        label: "from is inclusive and to is exclusive",
        input: {
          fromUtc: "2026-12-05T00:00:00.000Z",
          toUtc: "2026-12-10T00:00:00.000Z",
          userId: null,
          operation: null,
        },
        expectedIds: ["2"],
      },
      {
        label: "filtered by user",
        input: {
          fromUtc: "2026-01-01T00:00:00.000Z",
          toUtc: "2027-01-01T00:00:00.000Z",
          userId: memberA.id,
          operation: null,
        },
        expectedIds: ["2", "3"],
      },
      {
        label: "filtered by operation",
        input: {
          fromUtc: "2026-01-01T00:00:00.000Z",
          toUtc: "2027-01-01T00:00:00.000Z",
          userId: null,
          operation: "customer.create",
        },
        expectedIds: ["1", "3"],
      },
    ];
    for (const row of table) {
      const result = await auditLogList(
        { auditLogs: harness.auditLogs, now: harness.clock.now },
        harness.actorOf(ownerA),
        { ...row.input, limit: 50, offset: 0 },
      );
      expect(
        result.items.map((item) => item.id),
        row.label,
      ).toEqual(row.expectedIds);
      expect(result.total, row.label).toBe(row.expectedIds.length);
    }
    expect(harness.auditLogs.lastQuery?.tenantId).toBe("tenant-a");
  });

  it("pages the result with limit and offset and reports the total", async () => {
    const harness = await createTwoFactorTestHarness([ownerA]);
    await seedRows(harness, SEEDED_ROWS);

    const page = await auditLogList(
      { auditLogs: harness.auditLogs, now: harness.clock.now },
      harness.actorOf(ownerA),
      {
        fromUtc: "2026-01-01T00:00:00.000Z",
        toUtc: "2027-01-01T00:00:00.000Z",
        userId: null,
        operation: null,
        limit: 2,
        offset: 1,
      },
    );

    expect(page.items.map((item) => item.id)).toEqual(["2", "3"]);
    expect(page.total).toBe(3);
  });

  it("refuses a member of the tenant, who has no ownership", async () => {
    const harness = await createTwoFactorTestHarness([ownerA, memberA]);

    await expect(
      auditLogList(
        { auditLogs: harness.auditLogs, now: harness.clock.now },
        harness.actorOf(memberA),
        {
          fromUtc: "2026-01-01T00:00:00.000Z",
          toUtc: "2027-01-01T00:00:00.000Z",
          userId: null,
          operation: null,
          limit: 10,
          offset: 0,
        },
      ),
    ).rejects.toMatchObject({ kind: "forbidden" });
    expect(harness.auditLogs.lastQuery).toBeNull();
  });

  it.each([
    {
      label: "from after to",
      fromUtc: "2027-01-01T00:00:00.000Z",
      toUtc: "2026-01-01T00:00:00.000Z",
      limit: 10,
      offset: 0,
    },
    {
      label: "non-ISO period",
      fromUtc: "2026-13-45",
      toUtc: "2027-01-01T00:00:00.000Z",
      limit: 10,
      offset: 0,
    },
    {
      label: "limit zero",
      fromUtc: "2026-01-01T00:00:00.000Z",
      toUtc: "2027-01-01T00:00:00.000Z",
      limit: 0,
      offset: 0,
    },
    {
      label: "limit above 100",
      fromUtc: "2026-01-01T00:00:00.000Z",
      toUtc: "2027-01-01T00:00:00.000Z",
      limit: 101,
      offset: 0,
    },
    {
      label: "fractional limit",
      fromUtc: "2026-01-01T00:00:00.000Z",
      toUtc: "2027-01-01T00:00:00.000Z",
      limit: 1.5,
      offset: 0,
    },
    {
      label: "negative offset",
      fromUtc: "2026-01-01T00:00:00.000Z",
      toUtc: "2027-01-01T00:00:00.000Z",
      limit: 10,
      offset: -1,
    },
  ])("rejects $label as invalid", async ({ fromUtc, toUtc, limit, offset }) => {
    const harness = await createTwoFactorTestHarness([ownerA]);

    await expect(
      auditLogList(
        { auditLogs: harness.auditLogs, now: harness.clock.now },
        harness.actorOf(ownerA),
        {
          fromUtc,
          toUtc,
          userId: null,
          operation: null,
          limit,
          offset,
        },
      ),
    ).rejects.toBeInstanceOf(DomainError);
    expect(harness.auditLogs.lastQuery).toBeNull();
  });
});

describe("auditLogAppend", () => {
  it("appends an entry with a generated id and the UTC time of now", async () => {
    const harness = await createTwoFactorTestHarness([ownerA]);

    await auditLogAppend(
      { auditLogs: harness.auditLogs, now: harness.clock.now },
      {
        tenantId: "tenant-a",
        actorUserId: ownerA.id,
        operation: "tenant.settings_update",
        objectType: "Tenant",
        objectId: "tenant-a",
        outcome: "succeeded",
      },
    );

    expect(harness.auditLogs.rows).toEqual([
      expect.objectContaining({
        id: expect.stringMatching(/^[0-9a-f]{64}$/),
        occurredAt: "2026-12-28T09:00:00.000Z",
        operation: "tenant.settings_update",
      }),
    ]);
  });
});

describe("audit log never holds secrets", () => {
  it("keeps passwords, session and challenge tokens, one-time codes, recovery codes and the TOTP secret out of every row", async () => {
    const harness = await createTwoFactorTestHarness([ownerA]);
    const actor = harness.actorOf(ownerA);
    const started = await twoFactorCredentialSetupStart(
      harness.dependencies,
      actor,
    );
    const confirmed = await twoFactorCredentialSetupConfirm(
      harness.dependencies,
      actor,
      await totpCodeAt(
        started.secretBase32,
        totpTimeStepAt(harness.clock.current),
      ),
    );
    harness.clock.advanceMilliseconds(30_000);
    const step = await sessionCreateWithTwoFactor(
      harness.dependencies,
      ownerA.email,
      PASSWORD,
    );
    if (step.kind !== "second_step_required")
      throw new Error("expected second step");
    const issued = await sessionCompleteTwoFactor(
      harness.dependencies,
      step.challengeToken,
      {
        kind: "recovery_code",
        code: confirmed.recoveryCodes[0] ?? "",
      },
    );
    await expect(
      sessionCreateWithTwoFactor(
        harness.dependencies,
        ownerA.email,
        "wrong password value",
      ),
    ).rejects.toBeInstanceOf(DomainError);

    const serialized = JSON.stringify(harness.auditLogs.rows);
    expect(harness.auditLogs.rows.length).toBeGreaterThanOrEqual(4);
    for (const secret of [
      PASSWORD,
      "wrong password value",
      started.secretBase32,
      issued.token,
      step.challengeToken,
      ...confirmed.recoveryCodes,
      ...confirmed.recoveryCodes.map((code) => code.replace("-", "")),
    ]) {
      expect(serialized).not.toContain(secret);
    }
  });
});
