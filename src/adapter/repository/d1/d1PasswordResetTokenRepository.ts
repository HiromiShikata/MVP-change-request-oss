import type { PasswordResetTokenRepository } from "../../../domain/usecase/adapter-interface/repository/passwordResetTokenRepository";

export class D1PasswordResetTokenRepository
  implements PasswordResetTokenRepository
{
  constructor(private readonly database: D1Database) {}

  async create(
    id: string,
    userId: string,
    tokenHash: string,
    expiresAt: string,
    createdAt: string,
  ): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, ?, NULL, ?)",
      )
      .bind(id, userId, tokenHash, expiresAt, createdAt)
      .run();
  }

  async consume(tokenHash: string, now: string): Promise<string | null> {
    const row = await this.database
      .prepare(
        "UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id",
      )
      .bind(now, tokenHash, now)
      .first<{ user_id: string }>();
    return row?.user_id ?? null;
  }
}
