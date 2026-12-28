export interface TwoFactorRecoveryCodeRepository {
  replaceAll(userId: string, codeHashes: string[]): Promise<void>;
  consume(userId: string, codeHash: string, usedAt: string): Promise<boolean>;
  deleteAll(userId: string): Promise<void>;
}
