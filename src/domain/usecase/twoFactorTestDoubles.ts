import type { Actor } from "@/domain/entity/actor";
import type { AuditLog, AuditLogQuery } from "@/domain/entity/auditLog";
import type {
  SealedTwoFactorSecret,
  TwoFactorCredential,
} from "@/domain/entity/twoFactorCredential";
import {
  twoFactorCredentialAcceptsStep,
  twoFactorCredentialAfterFailure,
} from "@/domain/entity/twoFactorCredential";
import type { TwoFactorLoginChallenge } from "@/domain/entity/twoFactorLoginChallenge";
import type { User } from "@/domain/entity/user";
import { hashPassword } from "@/domain/password";
import type { AuditLogRepository } from "@/domain/usecase/adapter-interface/repository/auditLogRepository";
import type { TwoFactorCredentialRepository } from "@/domain/usecase/adapter-interface/repository/twoFactorCredentialRepository";
import type { TwoFactorLoginChallengeRepository } from "@/domain/usecase/adapter-interface/repository/twoFactorLoginChallengeRepository";
import type { TwoFactorRecoveryCodeRepository } from "@/domain/usecase/adapter-interface/repository/twoFactorRecoveryCodeRepository";
import type { TwoFactorSecretSealer } from "@/domain/usecase/adapter-interface/twoFactorSecretSealer";
import type { TwoFactorDependencies } from "@/domain/usecase/twoFactorDependencies";

export type TestUser = {
  id: string;
  tenantId: string | null;
  email: string;
  name: string;
  password: string;
  status: User["status"];
  isOwner: boolean;
  isSuperAdmin: boolean;
};

export class TestClock {
  public constructor(public current: Date) {}
  public now = (): Date => new Date(this.current.getTime());
  public advanceMilliseconds(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}

export class InMemoryTwoFactorCredentials
  implements TwoFactorCredentialRepository
{
  public readonly saved: TwoFactorCredential[] = [];
  private readonly rows = new Map<string, TwoFactorCredential>();
  public async findByUserId(
    userId: string,
  ): Promise<TwoFactorCredential | null> {
    return this.rows.get(userId) ?? null;
  }
  public async save(credential: TwoFactorCredential): Promise<void> {
    this.saved.push(structuredClone(credential));
    this.rows.set(credential.userId, structuredClone(credential));
  }
  public async tryAcceptTimeStep(
    userId: string,
    timeStep: number,
  ): Promise<boolean> {
    const credential = this.rows.get(userId);
    if (!credential || !twoFactorCredentialAcceptsStep(credential, timeStep)) {
      return false;
    }
    this.rows.set(userId, {
      ...credential,
      failedAttemptCount: 0,
      lockedUntil: null,
      lastUsedTimeStep: timeStep,
    });
    return true;
  }
  public async recordFailure(userId: string, now: Date): Promise<number> {
    const credential = this.rows.get(userId);
    if (!credential) return 0;
    const updated = twoFactorCredentialAfterFailure(credential, now);
    this.rows.set(userId, structuredClone(updated));
    return updated.failedAttemptCount;
  }
  public async resetFailures(userId: string): Promise<void> {
    const credential = this.rows.get(userId);
    if (!credential) return;
    this.rows.set(userId, {
      ...credential,
      failedAttemptCount: 0,
      lockedUntil: null,
    });
  }
  public async delete(userId: string): Promise<void> {
    this.rows.delete(userId);
  }
}

export class InMemoryTwoFactorRecoveryCodes
  implements TwoFactorRecoveryCodeRepository
{
  private readonly rows = new Map<
    string,
    { hash: string; usedAt: string | null }[]
  >();
  public async replaceAll(userId: string, codeHashes: string[]): Promise<void> {
    this.rows.set(
      userId,
      codeHashes.map((hash) => ({ hash, usedAt: null })),
    );
  }
  public async consume(
    userId: string,
    codeHash: string,
    usedAt: string,
  ): Promise<boolean> {
    const row = (this.rows.get(userId) ?? []).find(
      (candidate) => candidate.hash === codeHash && candidate.usedAt === null,
    );
    if (!row) return false;
    row.usedAt = usedAt;
    return true;
  }
  public async deleteAll(userId: string): Promise<void> {
    this.rows.delete(userId);
  }
  public hashesOf(userId: string): string[] {
    return (this.rows.get(userId) ?? []).map((row) => row.hash);
  }
  public unusedCount(userId: string): number {
    return (this.rows.get(userId) ?? []).filter((row) => row.usedAt === null)
      .length;
  }
}

export class InMemoryTwoFactorLoginChallenges
  implements TwoFactorLoginChallengeRepository
{
  public readonly created: TwoFactorLoginChallenge[] = [];
  private readonly rows = new Map<string, TwoFactorLoginChallenge>();
  public async create(challenge: TwoFactorLoginChallenge): Promise<void> {
    this.created.push(structuredClone(challenge));
    this.rows.set(challenge.tokenHash, { ...challenge });
  }
  public async findByTokenHash(
    tokenHash: string,
  ): Promise<TwoFactorLoginChallenge | null> {
    const row = this.rows.get(tokenHash);
    return row ? { ...row } : null;
  }
  public async markConsumed(
    tokenHash: string,
    consumedAt: string,
  ): Promise<boolean> {
    const row = this.rows.get(tokenHash);
    if (!row || row.consumedAt !== null) return false;
    row.consumedAt = consumedAt;
    return true;
  }
}

export class InMemoryAuditLogs implements AuditLogRepository {
  public readonly rows: AuditLog[] = [];
  public lastQuery: AuditLogQuery | null = null;
  public async append(log: AuditLog): Promise<void> {
    this.rows.push(structuredClone(log));
  }
  public async list(
    query: AuditLogQuery,
  ): Promise<{ items: AuditLog[]; total: number }> {
    this.lastQuery = query;
    const matched = this.rows.filter(
      (row) =>
        row.tenantId === query.tenantId &&
        row.occurredAt >= query.fromUtc &&
        row.occurredAt < query.toUtc &&
        (query.userId === null || row.actorUserId === query.userId) &&
        (query.operation === null || row.operation === query.operation),
    );
    return {
      items: matched.slice(query.offset, query.offset + query.limit),
      total: matched.length,
    };
  }
}

export class FakeTwoFactorSecretSealer implements TwoFactorSecretSealer {
  public async seal(secretBase32: string): Promise<SealedTwoFactorSecret> {
    return { ciphertext: `sealed:${btoa(secretBase32)}` };
  }
  public async open(sealed: SealedTwoFactorSecret): Promise<string> {
    return atob(sealed.ciphertext.replace(/^sealed:/, ""));
  }
}

export type TwoFactorTestHarness = {
  dependencies: TwoFactorDependencies;
  clock: TestClock;
  credentials: InMemoryTwoFactorCredentials;
  recoveryCodes: InMemoryTwoFactorRecoveryCodes;
  challenges: InMemoryTwoFactorLoginChallenges;
  auditLogs: InMemoryAuditLogs;
  sessionTokenHashes: string[];
  actorOf: (user: TestUser) => Actor;
  users: TestUser[];
};

export const TEST_ISSUER = "example-app";

export async function createTwoFactorTestHarness(
  users: TestUser[],
): Promise<TwoFactorTestHarness> {
  const clock = new TestClock(new Date("2026-12-28T09:00:00.000Z"));
  const hashed = await Promise.all(
    users.map(async (user) => ({
      id: user.id,
      tenantId: user.tenantId,
      email: user.email,
      name: user.name,
      passwordHash: await hashPassword(user.password),
      status: user.status,
      isSuperAdmin: user.isSuperAdmin,
    })),
  );
  const sessionTokenHashes: string[] = [];
  const actorOf = (user: TestUser): Actor => ({
    id: user.id,
    name: user.name,
    email: user.email,
    tenantId: user.tenantId,
    tenantName: null,
    isSuperAdmin: user.isSuperAdmin,
    isOwner: user.isOwner,
    permissions: [],
  });
  const credentials = new InMemoryTwoFactorCredentials();
  const recoveryCodes = new InMemoryTwoFactorRecoveryCodes();
  const challenges = new InMemoryTwoFactorLoginChallenges();
  const auditLogs = new InMemoryAuditLogs();
  const dependencies: TwoFactorDependencies = {
    users: {
      findById: async (id) => hashed.find((user) => user.id === id) ?? null,
      findByEmail: async (email) =>
        hashed.find((user) => user.email === email) ?? null,
    },
    sessions: {
      create: async (tokenHash) => {
        sessionTokenHashes.push(tokenHash);
      },
      findActorByUserId: async (userId) => {
        const user = users.find((candidate) => candidate.id === userId);
        return user ? actorOf(user) : null;
      },
    },
    twoFactorCredentials: credentials,
    twoFactorRecoveryCodes: recoveryCodes,
    twoFactorLoginChallenges: challenges,
    twoFactorSecretSealer: new FakeTwoFactorSecretSealer(),
    auditLogs,
    twoFactorIssuer: TEST_ISSUER,
    now: clock.now,
  };
  return {
    dependencies,
    clock,
    credentials,
    recoveryCodes,
    challenges,
    auditLogs,
    sessionTokenHashes,
    actorOf,
    users,
  };
}
