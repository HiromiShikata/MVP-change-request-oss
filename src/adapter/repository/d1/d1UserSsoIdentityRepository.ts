import type { UserSsoIdentity } from "../../../domain/entity/userSsoIdentity";
import type { UserSsoIdentityRepository } from "../../../domain/usecase/adapter-interface/repository/userSsoIdentityRepository";

type UserSsoIdentityRow = {
  tenant_id: string;
  user_id: string;
  issuer: string;
  subject: string;
  linked_at: string;
};

function toUserSsoIdentity(row: UserSsoIdentityRow): UserSsoIdentity {
  return {
    tenantId: row.tenant_id,
    userId: row.user_id,
    issuer: row.issuer,
    subject: row.subject,
    linkedAt: row.linked_at,
  };
}

export class D1UserSsoIdentityRepository implements UserSsoIdentityRepository {
  constructor(private readonly database: D1Database) {}

  async findByIssuerAndSubject(
    issuer: string,
    subject: string,
  ): Promise<UserSsoIdentity | null> {
    const row = await this.database
      .prepare(
        "SELECT tenant_id, user_id, issuer, subject, linked_at FROM user_sso_identities WHERE issuer = ? AND subject = ?",
      )
      .bind(issuer, subject)
      .first<UserSsoIdentityRow>();
    return row ? toUserSsoIdentity(row) : null;
  }

  async findByUserIdAndIssuer(
    userId: string,
    issuer: string,
  ): Promise<UserSsoIdentity | null> {
    const row = await this.database
      .prepare(
        "SELECT tenant_id, user_id, issuer, subject, linked_at FROM user_sso_identities WHERE user_id = ? AND issuer = ?",
      )
      .bind(userId, issuer)
      .first<UserSsoIdentityRow>();
    return row ? toUserSsoIdentity(row) : null;
  }

  async create(identity: UserSsoIdentity): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO user_sso_identities (tenant_id, user_id, issuer, subject, linked_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        identity.tenantId,
        identity.userId,
        identity.issuer,
        identity.subject,
        identity.linkedAt,
      )
      .run();
  }
}
