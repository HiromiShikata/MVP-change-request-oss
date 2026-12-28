export interface PasswordResetTokenRepository {
  create(
    id: string,
    userId: string,
    tokenHash: string,
    expiresAt: string,
    createdAt: string,
  ): Promise<void>;
  consume(tokenHash: string, now: string): Promise<string | null>;
}
