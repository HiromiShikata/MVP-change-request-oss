import type { Actor } from "@/domain/entity/actor";
import type { SsoConfiguration } from "@/domain/entity/ssoConfiguration";
import type { SsoSignInAttempt } from "@/domain/entity/ssoSignInAttempt";
import type { User } from "@/domain/entity/user";
import type { UserSsoIdentity } from "@/domain/entity/userSsoIdentity";
import type {
  OpenIdConnectProvider,
  OpenIdConnectVerifiedClaims,
} from "@/domain/usecase/adapter-interface/openIdConnectProvider";
import type { SsoClientSecretSealer } from "@/domain/usecase/adapter-interface/ssoClientSecretSealer";
import type { SsoDependencies } from "@/domain/usecase/ssoDependencies";
import {
  InMemoryAuditLogs,
  InMemoryTwoFactorCredentials,
  InMemoryTwoFactorLoginChallenges,
  TestClock,
} from "@/domain/usecase/twoFactorTestDoubles";

export class InMemorySsoConfigurations {
  row: SsoConfiguration | null = null;
  async findByTenantId(tenantId: string) {
    return this.row?.tenantId === tenantId ? structuredClone(this.row) : null;
  }
  async save(configuration: SsoConfiguration) {
    this.row = structuredClone(configuration);
  }
}
export class InMemorySsoSignInAttempts {
  rows = new Map<string, SsoSignInAttempt>();
  async create(attempt: SsoSignInAttempt) {
    this.rows.set(attempt.stateHash, structuredClone(attempt));
  }
  async findByStateHash(stateHash: string) {
    const row = this.rows.get(stateHash);
    return row ? structuredClone(row) : null;
  }
  async markConsumed(stateHash: string, consumedAt: string) {
    const row = this.rows.get(stateHash);
    if (!row || row.consumedAt !== null) return false;
    row.consumedAt = consumedAt;
    return true;
  }
}
export class InMemoryUserSsoIdentities {
  rows: UserSsoIdentity[] = [];
  async findByIssuerAndSubject(issuer: string, subject: string) {
    return (
      this.rows.find(
        (row) => row.issuer === issuer && row.subject === subject,
      ) ?? null
    );
  }
  async findByUserIdAndIssuer(userId: string, issuer: string) {
    return (
      this.rows.find((row) => row.userId === userId && row.issuer === issuer) ??
      null
    );
  }
  async create(identity: UserSsoIdentity) {
    this.rows.push(structuredClone(identity));
  }
}
export class FakeSsoClientSecretSealer implements SsoClientSecretSealer {
  async seal(clientSecret: string) {
    return { ciphertext: `sealed:${clientSecret}` };
  }
  async open(sealed: { ciphertext: string }) {
    return sealed.ciphertext.replace(/^sealed:/, "");
  }
}
export class FakeOpenIdConnectProvider implements OpenIdConnectProvider {
  claims: OpenIdConnectVerifiedClaims | null = null;
  error: Error | null = null;
  authorizationInput:
    | Parameters<OpenIdConnectProvider["buildAuthorizationUrl"]>[0]
    | null = null;
  exchangeInput:
    | Parameters<OpenIdConnectProvider["exchangeCodeForVerifiedClaims"]>[0]
    | null = null;
  async buildAuthorizationUrl(
    input: Parameters<OpenIdConnectProvider["buildAuthorizationUrl"]>[0],
  ) {
    this.authorizationInput = input;
    return `https://provider.test/auth?state=${input.state}`;
  }
  async exchangeCodeForVerifiedClaims(
    input: Parameters<
      OpenIdConnectProvider["exchangeCodeForVerifiedClaims"]
    >[0],
  ) {
    this.exchangeInput = input;
    if (this.error) throw this.error;
    if (!this.claims) throw new Error("claims not configured");
    return this.claims;
  }
}
export class InMemorySessions {
  rows: {
    tokenHash: string;
    userId: string;
    expiresAt: string;
    createdAt: string;
  }[] = [];
  actors = new Map<string, Actor>();
  async create(
    tokenHash: string,
    userId: string,
    expiresAt: string,
    createdAt: string,
  ) {
    this.rows.push({ tokenHash, userId, expiresAt, createdAt });
  }
  async findActorByUserId(userId: string) {
    return this.actors.get(userId) ?? null;
  }
}
export function createSsoHarness(users: User[] = []) {
  const clock = new TestClock(new Date("2026-12-28T09:00:00.000Z"));
  const configurations = new InMemorySsoConfigurations();
  const attempts = new InMemorySsoSignInAttempts();
  const identities = new InMemoryUserSsoIdentities();
  const provider = new FakeOpenIdConnectProvider();
  const sessions = new InMemorySessions();
  const credentials = new InMemoryTwoFactorCredentials();
  const challenges = new InMemoryTwoFactorLoginChallenges();
  const auditLogs = new InMemoryAuditLogs();
  const actorOf = (user: User): Actor => ({
    id: user.id,
    name: user.name,
    email: user.email,
    tenantId: user.tenantId,
    tenantName: null,
    isOwner: true,
    isSuperAdmin: user.isSuperAdmin,
    permissions: [],
  });
  for (const user of users) sessions.actors.set(user.id, actorOf(user));
  const dependencies: SsoDependencies = {
    users: {
      findById: async (id) => users.find((user) => user.id === id) ?? null,
      findByEmail: async (email) =>
        users.find((user) => user.email === email) ?? null,
    },
    sessions,
    twoFactorCredentials: credentials,
    twoFactorLoginChallenges: challenges,
    ssoConfigurations: configurations,
    ssoSignInAttempts: attempts,
    userSsoIdentities: identities,
    ssoClientSecretSealer: new FakeSsoClientSecretSealer(),
    openIdConnectProvider: provider,
    auditLogs,
    now: clock.now,
  };
  return {
    clock,
    configurations,
    attempts,
    identities,
    provider,
    sessions,
    credentials,
    challenges,
    auditLogs,
    dependencies,
    actorOf,
    users,
  };
}
