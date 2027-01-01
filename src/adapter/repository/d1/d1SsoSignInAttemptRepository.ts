import type { SsoSignInAttempt } from "../../../domain/entity/ssoSignInAttempt";
import type { SsoSignInAttemptRepository } from "../../../domain/usecase/adapter-interface/repository/ssoSignInAttemptRepository";

type SsoSignInAttemptRow = {
  state_hash: string;
  tenant_id: string;
  nonce: string;
  code_verifier: string;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
};

function toSsoSignInAttempt(row: SsoSignInAttemptRow): SsoSignInAttempt {
  return {
    stateHash: row.state_hash,
    tenantId: row.tenant_id,
    nonce: row.nonce,
    codeVerifier: row.code_verifier,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    createdAt: row.created_at,
  };
}

export class D1SsoSignInAttemptRepository
  implements SsoSignInAttemptRepository
{
  constructor(private readonly database: D1Database) {}

  async create(attempt: SsoSignInAttempt): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO sso_sign_in_attempts (state_hash, tenant_id, nonce, code_verifier, expires_at, consumed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        attempt.stateHash,
        attempt.tenantId,
        attempt.nonce,
        attempt.codeVerifier,
        attempt.expiresAt,
        attempt.consumedAt,
        attempt.createdAt,
      )
      .run();
  }

  async findByStateHash(stateHash: string): Promise<SsoSignInAttempt | null> {
    const row = await this.database
      .prepare("SELECT * FROM sso_sign_in_attempts WHERE state_hash = ?")
      .bind(stateHash)
      .first<SsoSignInAttemptRow>();
    return row ? toSsoSignInAttempt(row) : null;
  }

  async markConsumed(stateHash: string, consumedAt: string): Promise<boolean> {
    const result = await this.database
      .prepare(
        "UPDATE sso_sign_in_attempts SET consumed_at = ? WHERE state_hash = ? AND consumed_at IS NULL",
      )
      .bind(consumedAt, stateHash)
      .run();
    return result.meta.changes === 1;
  }
}
