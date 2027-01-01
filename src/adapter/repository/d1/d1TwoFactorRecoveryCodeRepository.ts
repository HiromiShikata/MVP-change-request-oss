import type { TwoFactorRecoveryCodeRepository } from "../../../domain/usecase/adapter-interface/repository/twoFactorRecoveryCodeRepository";

export class D1TwoFactorRecoveryCodeRepository
  implements TwoFactorRecoveryCodeRepository
{
  constructor(private readonly database: D1Database) {}

  async replaceAll(userId: string, codeHashes: string[]): Promise<void> {
    const statements = [
      this.database
        .prepare("DELETE FROM two_factor_recovery_codes WHERE user_id = ?")
        .bind(userId),
      ...codeHashes.map((codeHash) =>
        this.database
          .prepare(
            "INSERT INTO two_factor_recovery_codes (user_id, code_hash, used_at) VALUES (?, ?, NULL)",
          )
          .bind(userId, codeHash),
      ),
    ];
    await this.database.batch(statements);
  }

  async consume(
    userId: string,
    codeHash: string,
    usedAt: string,
  ): Promise<boolean> {
    const result = await this.database
      .prepare(
        "UPDATE two_factor_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL",
      )
      .bind(usedAt, userId, codeHash)
      .run();
    return result.meta.changes > 0;
  }

  async deleteAll(userId: string): Promise<void> {
    await this.database
      .prepare("DELETE FROM two_factor_recovery_codes WHERE user_id = ?")
      .bind(userId)
      .run();
  }
}
