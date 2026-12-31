import {
  TWO_FACTOR_LOCK_MILLISECONDS,
  TWO_FACTOR_MAX_FAILED_ATTEMPTS,
  type TwoFactorCredential,
} from "../../../domain/entity/twoFactorCredential";
import type { TwoFactorCredentialRepository } from "../../../domain/usecase/adapter-interface/repository/twoFactorCredentialRepository";

type TwoFactorCredentialRow = {
  user_id: string;
  sealed_secret: string;
  enabled_at: string | null;
  last_used_time_step: number | null;
  failed_attempt_count: number;
  locked_until: string | null;
  created_at: string;
};

function twoFactorCredentialFromRow(
  row: TwoFactorCredentialRow,
): TwoFactorCredential {
  return {
    userId: row.user_id,
    sealedSecret: { ciphertext: row.sealed_secret },
    enabledAt: row.enabled_at,
    lastUsedTimeStep: row.last_used_time_step,
    failedAttemptCount: row.failed_attempt_count,
    lockedUntil: row.locked_until,
    createdAt: row.created_at,
  };
}

export class D1TwoFactorCredentialRepository
  implements TwoFactorCredentialRepository
{
  constructor(private readonly database: D1Database) {}

  async findByUserId(userId: string): Promise<TwoFactorCredential | null> {
    const row = await this.database
      .prepare("SELECT * FROM two_factor_credentials WHERE user_id = ?")
      .bind(userId)
      .first<TwoFactorCredentialRow>();
    return row ? twoFactorCredentialFromRow(row) : null;
  }

  async save(credential: TwoFactorCredential): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO two_factor_credentials (user_id, sealed_secret, enabled_at, last_used_time_step, failed_attempt_count, locked_until, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           sealed_secret = excluded.sealed_secret,
           enabled_at = excluded.enabled_at,
           last_used_time_step = excluded.last_used_time_step,
           failed_attempt_count = excluded.failed_attempt_count,
           locked_until = excluded.locked_until`,
      )
      .bind(
        credential.userId,
        credential.sealedSecret.ciphertext,
        credential.enabledAt,
        credential.lastUsedTimeStep,
        credential.failedAttemptCount,
        credential.lockedUntil,
        credential.createdAt,
      )
      .run();
  }

  async tryAcceptTimeStep(userId: string, timeStep: number): Promise<boolean> {
    const result = await this.database
      .prepare(
        `UPDATE two_factor_credentials
         SET last_used_time_step = ?, failed_attempt_count = 0, locked_until = NULL
         WHERE user_id = ? AND (last_used_time_step IS NULL OR last_used_time_step < ?)`,
      )
      .bind(timeStep, userId, timeStep)
      .run();
    return result.meta.changes > 0;
  }

  async recordFailure(userId: string, now: Date): Promise<number> {
    const lockedUntil = new Date(
      now.getTime() + TWO_FACTOR_LOCK_MILLISECONDS,
    ).toISOString();
    const row = await this.database
      .prepare(
        `UPDATE two_factor_credentials
         SET failed_attempt_count = failed_attempt_count + 1,
             locked_until = CASE WHEN failed_attempt_count + 1 >= ? THEN ? ELSE locked_until END
         WHERE user_id = ?
         RETURNING failed_attempt_count`,
      )
      .bind(TWO_FACTOR_MAX_FAILED_ATTEMPTS, lockedUntil, userId)
      .first<{ failed_attempt_count: number }>();
    if (!row) {
      throw new Error(
        `two-factor credential does not exist for user ${userId}`,
      );
    }
    return row.failed_attempt_count;
  }

  async resetFailures(userId: string): Promise<void> {
    await this.database
      .prepare(
        "UPDATE two_factor_credentials SET failed_attempt_count = 0, locked_until = NULL WHERE user_id = ?",
      )
      .bind(userId)
      .run();
  }

  async delete(userId: string): Promise<void> {
    await this.database
      .prepare("DELETE FROM two_factor_credentials WHERE user_id = ?")
      .bind(userId)
      .run();
  }
}
