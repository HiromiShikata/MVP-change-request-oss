import type { TwoFactorLoginChallenge } from "../../../domain/entity/twoFactorLoginChallenge";
import type { TwoFactorLoginChallengeRepository } from "../../../domain/usecase/adapter-interface/repository/twoFactorLoginChallengeRepository";

type TwoFactorLoginChallengeRow = {
  token_hash: string;
  user_id: string;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
};

export class D1TwoFactorLoginChallengeRepository
  implements TwoFactorLoginChallengeRepository
{
  constructor(private readonly database: D1Database) {}

  async create(challenge: TwoFactorLoginChallenge): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO two_factor_login_challenges (token_hash, user_id, expires_at, consumed_at, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        challenge.tokenHash,
        challenge.userId,
        challenge.expiresAt,
        challenge.consumedAt,
        challenge.createdAt,
      )
      .run();
  }

  async findByTokenHash(
    tokenHash: string,
  ): Promise<TwoFactorLoginChallenge | null> {
    const row = await this.database
      .prepare("SELECT * FROM two_factor_login_challenges WHERE token_hash = ?")
      .bind(tokenHash)
      .first<TwoFactorLoginChallengeRow>();
    if (!row) {
      return null;
    }
    return {
      tokenHash: row.token_hash,
      userId: row.user_id,
      expiresAt: row.expires_at,
      consumedAt: row.consumed_at,
      createdAt: row.created_at,
    };
  }

  async markConsumed(tokenHash: string, consumedAt: string): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE two_factor_login_challenges
         SET consumed_at = ?
         WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
      )
      .bind(consumedAt, tokenHash, consumedAt)
      .run();
    return result.meta.changes > 0;
  }
}
