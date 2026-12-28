import type {
  UserInvitationAccept,
  UserInvitationCreate,
  UserInvitationDetail,
  UserInvitationRepository,
} from "../../../domain/usecase/adapter-interface/repository/userInvitationRepository";

export class D1UserInvitationRepository implements UserInvitationRepository {
  constructor(private readonly database: D1Database) {}

  async replace(invitation: UserInvitationCreate): Promise<void> {
    await this.database.batch([
      this.database
        .prepare(
          "DELETE FROM user_invitations WHERE user_id = ? AND accepted_at IS NULL",
        )
        .bind(invitation.userId),
      this.database
        .prepare(
          "INSERT INTO user_invitations (id, tenant_id, user_id, token_hash, invited_by_user_id, expires_at, accepted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)",
        )
        .bind(
          invitation.id,
          invitation.tenantId,
          invitation.userId,
          invitation.tokenHash,
          invitation.invitedByUserId,
          invitation.expiresAt,
          invitation.createdAt,
        ),
    ]);
  }

  async findPending(
    tokenHash: string,
    now: string,
  ): Promise<UserInvitationDetail | null> {
    const row = await this.database
      .prepare(
        "SELECT user_invitations.id, users.id AS user_id, users.email, users.name, tenants.name AS tenant_name, user_invitations.invited_by_user_id FROM user_invitations JOIN users ON users.id = user_invitations.user_id JOIN tenants ON tenants.id = user_invitations.tenant_id WHERE user_invitations.token_hash = ? AND user_invitations.accepted_at IS NULL AND user_invitations.expires_at > ? AND users.status IN ('invited', 'uninvited') AND tenants.status = 'active'",
      )
      .bind(tokenHash, now)
      .first<{
        id: string;
        user_id: string;
        email: string;
        name: string;
        tenant_name: string;
        invited_by_user_id: string;
      }>();
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          email: row.email,
          name: row.name,
          tenantName: row.tenant_name,
          invitedByUserId: row.invited_by_user_id,
        }
      : null;
  }

  async accept(acceptance: UserInvitationAccept): Promise<boolean> {
    const claimed = await this.database
      .prepare(
        "UPDATE user_invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL",
      )
      .bind(acceptance.acceptedAt, acceptance.invitationId)
      .run();
    if (claimed.meta.changes !== 1) {
      return false;
    }
    await this.database
      .prepare(
        "UPDATE users SET name = ?, password_hash = ?, status = 'active' WHERE id = ?",
      )
      .bind(acceptance.name, acceptance.passwordHash, acceptance.userId)
      .run();
    return true;
  }
}
