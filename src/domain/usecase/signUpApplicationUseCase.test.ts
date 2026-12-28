import { describe, expect, it } from "vitest";

import { DomainError, type DomainErrorKind } from "@/domain/entity/domainError";
import type { LegalDocumentVersions } from "@/domain/entity/legalDocument";
import type { SignUpApplication } from "@/domain/entity/signUpApplication";
import {
  type SubscriptionAccessDecision,
  subscriptionAccessDecide,
  type TenantAction,
} from "@/domain/entity/subscriptionAccess";
import { sha256Hex } from "@/domain/entity/token";
import type { User } from "@/domain/entity/user";
import { hashPassword } from "@/domain/password";
import type {
  SignUpApplicationCompletion,
  SignUpApplicationRepository,
} from "@/domain/usecase/adapter-interface/repository/signUpApplicationRepository";
import type { SignUpMailer } from "@/domain/usecase/adapter-interface/signUpMailer";
import type { SignUpApplicationDependencies } from "@/domain/usecase/signUpApplicationDependencies";
import {
  type SignUpApplicationInput,
  signUpApplicationConfirm,
  signUpApplicationRequest,
  signUpApplicationResend,
} from "@/domain/usecase/signUpApplicationUseCase";

const ORIGIN = "https://app.example.test";
const START = "2026-12-28T00:00:00.000Z";
type SignUpApplicationCompletionResult = "completed" | "already_confirmed";

class InMemorySignUpApplicationRepository
  implements SignUpApplicationRepository
{
  public readonly applications = new Map<string, SignUpApplication>();
  public readonly completions: SignUpApplicationCompletion[] = [];
  public completionResult: SignUpApplicationCompletionResult = "completed";
  public constructor(private readonly callLog: string[] = []) {}

  public async savePending(application: SignUpApplication): Promise<void> {
    this.callLog.push("savePending");
    for (const [id, existing] of this.applications) {
      if (
        existing.status === "pending" &&
        existing.email === application.email
      ) {
        this.applications.delete(id);
      }
    }
    this.applications.set(application.id, application);
  }

  public async findPendingByEmail(
    email: string,
  ): Promise<SignUpApplication | null> {
    this.callLog.push("findPendingByEmail");
    return (
      [...this.applications.values()].find(
        (item) => item.status === "pending" && item.email === email,
      ) ?? null
    );
  }

  public async findByTokenHash(
    tokenHash: string,
  ): Promise<SignUpApplication | null> {
    return (
      [...this.applications.values()].find(
        (item) => item.tokenHash === tokenHash,
      ) ?? null
    );
  }

  public async replaceToken(
    email: string,
    tokenHash: string,
    tokenExpiresAt: string,
  ): Promise<void> {
    this.callLog.push("replaceToken");
    const application = [...this.applications.values()].find(
      (item) => item.status === "pending" && item.email === email,
    );
    if (!application) return;
    this.applications.set(application.id, {
      ...application,
      tokenHash,
      tokenExpiresAt,
    });
  }

  public async complete(
    completion: SignUpApplicationCompletion,
  ): Promise<SignUpApplicationCompletionResult> {
    if (this.completionResult === "already_confirmed") {
      return this.completionResult;
    }
    const application = this.applications.get(completion.applicationId);
    if (!application) {
      throw new Error("application not found");
    }
    this.applications.set(completion.applicationId, {
      ...application,
      status: "confirmed",
      confirmedAt: completion.confirmedAt,
    });
    this.completions.push(completion);
    return this.completionResult;
  }
}

type SignUpMailMessage =
  | { kind: "confirmation"; recipientEmail: string; token: string }
  | { kind: "alreadyRegistered"; recipientEmail: string }
  | { kind: "none"; recipientEmail: string };

class RecordingSignUpMailer implements SignUpMailer {
  public readonly messages: SignUpMailMessage[] = [];
  public constructor(private readonly callLog: string[] = []) {}
  public async enqueue(message: SignUpMailMessage): Promise<void> {
    this.callLog.push("enqueue");
    this.messages.push(message);
  }
}

class InMemoryUsers {
  public readonly emails = new Set<string>();
  public constructor(private readonly callLog: string[] = []) {}
  public async findByEmail(email: string): Promise<User | null> {
    this.callLog.push("findByEmail");
    if (!this.emails.has(email)) {
      return null;
    }
    return {
      id: "existing-user",
      tenantId: "existing-tenant",
      email,
      name: "Existing",
      passwordHash: null,
      status: "active",
      isSuperAdmin: false,
    };
  }
}

type Harness = {
  dependencies: SignUpApplicationDependencies;
  hashCalls: string[];
  repository: InMemorySignUpApplicationRepository;
  mailer: RecordingSignUpMailer;
  users: InMemoryUsers;
  versions: LegalDocumentVersions;
  clock: { set(iso: string): void };
  calls: string[];
};

function harnessCreate(): Harness {
  let current = new Date(START);
  const calls: string[] = [];
  const repository = new InMemorySignUpApplicationRepository(calls);
  const mailer = new RecordingSignUpMailer(calls);
  const users = new InMemoryUsers(calls);
  const versions: LegalDocumentVersions = {
    terms_of_service: "2026-12-01",
    privacy_policy: "2026-12-01",
  };
  const hashCalls: string[] = [];
  return {
    repository,
    mailer,
    users,
    versions,
    hashCalls,
    clock: {
      set(iso: string) {
        current = new Date(iso);
      },
    },
    dependencies: {
      users,
      signUpApplications: repository,
      signUpMailer: mailer,
      origin: ORIGIN,
      now: () => new Date(current),
      legalDocumentVersions: versions,
      hashPassword: async (password: string) => {
        calls.push("hashPassword");
        hashCalls.push(password);
        return hashPassword(password);
      },
    },
    calls,
  };
}

function inputCreate(
  overrides: Partial<SignUpApplicationInput> = {},
): SignUpApplicationInput {
  return {
    organizationName: " Example Co. ",
    ownerName: " Taro ",
    email: " Owner@Example.TEST ",
    password: "password-123",
    consents: [
      { documentKind: "terms_of_service", documentVersion: "2026-12-01" },
      { documentKind: "privacy_policy", documentVersion: "2026-12-01" },
    ],
    ...overrides,
  };
}

function tokenFromLastMail(mailer: RecordingSignUpMailer): string {
  const last = mailer.messages.at(-1);
  if (last?.kind !== "confirmation") {
    throw new Error("expected a confirmation message");
  }
  return last.token;
}

async function requestAndGetToken(harness: Harness): Promise<string> {
  await signUpApplicationRequest(harness.dependencies, inputCreate());
  return tokenFromLastMail(harness.mailer);
}

describe("signUpApplicationRequest", () => {
  it("stores a pending application with the token hash, the consents and the normalized fields, then sends the confirmation", async () => {
    const harness = harnessCreate();
    const outcome = await signUpApplicationRequest(
      harness.dependencies,
      inputCreate(),
    );
    expect(outcome).toBe("confirmation_sent");
    const [application] = [...harness.repository.applications.values()];
    const token = tokenFromLastMail(harness.mailer);
    expect(application).toMatchObject({
      organizationName: "Example Co.",
      ownerName: "Taro",
      email: "owner@example.test",
      status: "pending",
      tokenHash: await sha256Hex(token),
      tokenExpiresAt: "2026-12-29T00:00:00.000Z",
      createdAt: START,
      confirmedAt: null,
      consents: [
        {
          documentKind: "terms_of_service",
          documentVersion: "2026-12-01",
          consentedAt: START,
        },
        {
          documentKind: "privacy_policy",
          documentVersion: "2026-12-01",
          consentedAt: START,
        },
      ],
    });
    expect(application.passwordHash).not.toContain("password-123");
    expect(application.tokenHash).not.toBe(token);
    expect(harness.mailer.messages).toEqual([
      { kind: "confirmation", recipientEmail: "owner@example.test", token },
    ]);
  });

  it.each<{
    name: string;
    input: Partial<SignUpApplicationInput>;
    kind: DomainErrorKind;
  }>([
    {
      name: "empty organization name",
      input: { organizationName: "  " },
      kind: "invalid",
    },
    { name: "empty owner name", input: { ownerName: "" }, kind: "invalid" },
    {
      name: "malformed email",
      input: { email: "not-an-email" },
      kind: "invalid",
    },
    {
      name: "password shorter than the minimum",
      input: { password: "short" },
      kind: "invalid",
    },
  ])("rejects $name without storing anything", async ({ input, kind }) => {
    const harness = harnessCreate();
    await expect(
      signUpApplicationRequest(harness.dependencies, inputCreate(input)),
    ).rejects.toMatchObject({ kind });
    expect(harness.repository.applications.size).toBe(0);
    expect(harness.mailer.messages).toHaveLength(0);
  });

  it.each([
    {
      name: "no consent",
      consents: [],
      message: "利用規約とプライバシーポリシーの両方に同意してください",
    },
    {
      name: "only the terms of service",
      consents: [
        {
          documentKind: "terms_of_service" as const,
          documentVersion: "2026-12-01",
        },
      ],
      message: "利用規約とプライバシーポリシーの両方に同意してください",
    },
    {
      name: "terms of service at an outdated version",
      consents: [
        {
          documentKind: "terms_of_service" as const,
          documentVersion: "2026-11-01",
        },
        {
          documentKind: "privacy_policy" as const,
          documentVersion: "2026-12-01",
        },
      ],
      message:
        "同意した版が最新ではありません。最新の版を読んで同意してください",
    },
  ])(
    "rejects $name with a defined message and stores nothing",
    async ({ consents, message }) => {
      const harness = harnessCreate();
      await expect(
        signUpApplicationRequest(
          harness.dependencies,
          inputCreate({ consents }),
        ),
      ).rejects.toThrow(new DomainError("invalid", message));
      expect(harness.repository.applications.size).toBe(0);
      expect(harness.mailer.messages).toHaveLength(0);
    },
  );

  it("answers the same way for a registered email and stores a pending record without sending its token", async () => {
    const harness = harnessCreate();
    harness.users.emails.add("owner@example.test");
    const outcome = await signUpApplicationRequest(
      harness.dependencies,
      inputCreate(),
    );
    expect(outcome).toBe("confirmation_sent");
    expect(harness.repository.applications.size).toBe(1);
    expect(harness.mailer.messages).toEqual([
      { kind: "alreadyRegistered", recipientEmail: "owner@example.test" },
    ]);
  });

  it.each([
    {
      name: "unregistered",
      registered: false,
      expectedKind: "confirmation",
    },
    {
      name: "registered",
      registered: true,
      expectedKind: "alreadyRegistered",
    },
  ])(
    "uses the same request ports once for $name email",
    async ({ registered, expectedKind }) => {
      const harness = harnessCreate();
      if (registered) harness.users.emails.add("owner@example.test");
      await signUpApplicationRequest(harness.dependencies, inputCreate());
      expect(harness.hashCalls).toEqual(["password-123"]);
      expect(harness.calls).toEqual([
        "hashPassword",
        "findByEmail",
        "savePending",
        "enqueue",
      ]);
      const [application] = [...harness.repository.applications.values()];
      expect(application.tokenHash).toMatch(/\S/);
      expect(harness.mailer.messages).toMatchObject([
        { kind: expectedKind, recipientEmail: "owner@example.test" },
      ]);
    },
  );

  it("replaces an earlier pending application for the same email, so the earlier token no longer confirms", async () => {
    const harness = harnessCreate();
    const firstToken = await requestAndGetToken(harness);
    await signUpApplicationRequest(harness.dependencies, inputCreate());
    expect(harness.repository.applications.size).toBe(1);
    const outcome = await signUpApplicationConfirm(
      harness.dependencies,
      firstToken,
    );
    expect(outcome).toEqual({ outcome: "invalid_token" });
  });
});

describe("signUpApplicationResend", () => {
  it("issues a new token, invalidates the old one and sends the new link to the same address", async () => {
    const harness = harnessCreate();
    const oldToken = await requestAndGetToken(harness);
    harness.clock.set("2026-12-28T01:00:00.000Z");
    const outcome = await signUpApplicationResend(
      harness.dependencies,
      " Owner@Example.TEST ",
    );
    expect(outcome).toBe("confirmation_sent");
    const newToken = tokenFromLastMail(harness.mailer);
    expect(newToken).not.toBe(oldToken);
    expect(harness.mailer.messages.at(-1)).toMatchObject({
      kind: "confirmation",
      recipientEmail: "owner@example.test",
    });
    expect(
      await signUpApplicationConfirm(harness.dependencies, oldToken),
    ).toEqual({
      outcome: "invalid_token",
    });
    const [application] = [...harness.repository.applications.values()];
    expect(application.tokenExpiresAt).toBe("2026-12-29T01:00:00.000Z");
    expect(
      await signUpApplicationConfirm(harness.dependencies, newToken),
    ).toMatchObject({
      outcome: "confirmed",
    });
  });

  it.each([
    {
      name: "unregistered email with a pending application",
      registered: false,
      pending: true,
      expectedKind: "confirmation",
    },
    {
      name: "unregistered email without a pending application",
      registered: false,
      pending: false,
      expectedKind: "none",
    },
    {
      name: "registered email with a pending application",
      registered: true,
      pending: true,
      expectedKind: "alreadyRegistered",
    },
    {
      name: "registered email without a pending application",
      registered: true,
      pending: false,
      expectedKind: "alreadyRegistered",
    },
  ])(
    "uses the same resend ports once for $name",
    async ({ registered, pending, expectedKind }) => {
      const harness = harnessCreate();
      if (pending) await requestAndGetToken(harness);
      if (registered) harness.users.emails.add("owner@example.test");
      harness.calls.length = 0;
      harness.mailer.messages.length = 0;
      const outcome = await signUpApplicationResend(
        harness.dependencies,
        "owner@example.test",
      );
      expect(outcome).toBe("confirmation_sent");
      expect(harness.calls).toEqual([
        "findByEmail",
        "findPendingByEmail",
        "replaceToken",
        "enqueue",
      ]);
      expect(harness.mailer.messages).toHaveLength(1);
      expect(harness.mailer.messages[0]).toMatchObject({
        kind: expectedKind,
        recipientEmail: "owner@example.test",
      });
    },
  );

  it("sends nothing for a malformed address", async () => {
    const harness = harnessCreate();
    const outcome = await signUpApplicationResend(
      harness.dependencies,
      "not-an-email",
    );
    expect(outcome).toBe("confirmation_sent");
    expect(harness.mailer.messages).toHaveLength(0);
  });
});

describe("signUpApplicationConfirm", () => {
  it("creates the tenant, owner user, owner role and consent records, then marks the application confirmed", async () => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    const outcome = await signUpApplicationConfirm(harness.dependencies, token);
    expect(outcome.outcome).toBe("confirmed");
    if (outcome.outcome !== "confirmed") {
      throw new Error("expected confirmed");
    }
    const [completion] = harness.repository.completions;
    expect(completion.tenant).toEqual({
      tenantId: outcome.tenantId,
      tenantName: "Example Co.",
      ownerRoleId: completion.tenant.ownerRoleId,
      ownerUserId: outcome.ownerUserId,
      ownerName: "Taro",
      ownerEmail: "owner@example.test",
      createdAt: START,
    });
    expect(completion.ownerPasswordHash).toMatch(/\S/);
    expect(completion.consents).toEqual([
      expect.objectContaining({
        userId: outcome.ownerUserId,
        documentKind: "terms_of_service",
        documentVersion: "2026-12-01",
        consentedAt: START,
      }),
      expect.objectContaining({
        userId: outcome.ownerUserId,
        documentKind: "privacy_policy",
        documentVersion: "2026-12-01",
        consentedAt: START,
      }),
    ]);
    expect(completion.confirmedAt).toBe(START);
    expect(completion.subscription).toEqual({
      tenantId: outcome.tenantId,
      planCode: "small",
      status: "awaiting_first_payment",
      currentPeriodStartAt: null,
      currentPeriodEndAt: null,
      contractEndedAt: null,
      dataDeletedAt: null,
      notificationIdsAtLastOccurredAt: [],
      lastNotificationOccurredAt: null,
      version: 0,
    });
    const [application] = [...harness.repository.applications.values()];
    expect(application.status).toBe("confirmed");
  });

  it("gives a tenant completed through sign-up the first-payment subscription: use is refused and manage_billing is allowed", async () => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    const outcome = await signUpApplicationConfirm(harness.dependencies, token);
    expect(outcome.outcome).toBe("confirmed");
    const [completion] = harness.repository.completions;
    const cases: {
      action: TenantAction;
      expected: SubscriptionAccessDecision;
    }[] = [
      {
        action: "use",
        expected: { allowed: false, reason: "subscription_inactive" },
      },
      { action: "manage_billing", expected: { allowed: true } },
    ];
    for (const testCase of cases) {
      expect(
        subscriptionAccessDecide({
          subscription: completion.subscription,
          isOwner: true,
          action: testCase.action,
          now: new Date(START),
        }),
      ).toEqual(testCase.expected);
    }
  });

  it("rejects an unknown token as invalid_token without creating anything", async () => {
    const harness = harnessCreate();
    await requestAndGetToken(harness);
    expect(
      await signUpApplicationConfirm(harness.dependencies, "unknown-token"),
    ).toEqual({ outcome: "invalid_token" });
    expect(harness.repository.completions).toHaveLength(0);
  });

  it.each([
    {
      name: "one millisecond before expiry",
      now: "2026-12-28T23:59:59.999Z",
      outcome: "confirmed",
    },
    {
      name: "exactly at expiry",
      now: "2026-12-29T00:00:00.000Z",
      outcome: "expired",
    },
    {
      name: "after expiry",
      now: "2026-12-30T00:00:00.000Z",
      outcome: "expired",
    },
  ])("returns $outcome when confirming $name", async ({ now, outcome }) => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    harness.clock.set(now);
    expect(
      await signUpApplicationConfirm(harness.dependencies, token),
    ).toMatchObject({
      outcome,
    });
    expect(harness.repository.completions).toHaveLength(
      outcome === "confirmed" ? 1 : 0,
    );
  });

  it("lets an expired applicant resend and confirm with the new link", async () => {
    const harness = harnessCreate();
    const oldToken = await requestAndGetToken(harness);
    harness.clock.set("2026-12-30T00:00:00.000Z");
    expect(
      await signUpApplicationConfirm(harness.dependencies, oldToken),
    ).toEqual({
      outcome: "expired",
    });
    await signUpApplicationResend(harness.dependencies, "owner@example.test");
    const newToken = tokenFromLastMail(harness.mailer);
    expect(
      await signUpApplicationConfirm(harness.dependencies, newToken),
    ).toMatchObject({
      outcome: "confirmed",
    });
  });

  it("rejects a reused token as already_used and creates the tenant only once", async () => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    await signUpApplicationConfirm(harness.dependencies, token);
    expect(await signUpApplicationConfirm(harness.dependencies, token)).toEqual(
      {
        outcome: "already_used",
      },
    );
    expect(harness.repository.completions).toHaveLength(1);
  });

  it("returns already_used when completion already happened concurrently and creates nothing", async () => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    harness.repository.completionResult = "already_confirmed";

    expect(await signUpApplicationConfirm(harness.dependencies, token)).toEqual(
      {
        outcome: "already_used",
      },
    );
    expect(harness.repository.completions).toHaveLength(0);
    const [application] = [...harness.repository.applications.values()];
    expect(application.status).toBe("pending");
  });

  it("rejects consent outdated since the request as consent_outdated and creates nothing", async () => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    harness.versions.privacy_policy = "2027-01-01";
    expect(await signUpApplicationConfirm(harness.dependencies, token)).toEqual(
      {
        outcome: "consent_outdated",
      },
    );
    expect(harness.repository.completions).toHaveLength(0);
  });

  it("returns already_registered when the email was registered after the request, and creates nothing", async () => {
    const harness = harnessCreate();
    const token = await requestAndGetToken(harness);
    harness.users.emails.add("owner@example.test");
    expect(await signUpApplicationConfirm(harness.dependencies, token)).toEqual(
      {
        outcome: "already_registered",
      },
    );
    expect(harness.repository.completions).toHaveLength(0);
  });
});
