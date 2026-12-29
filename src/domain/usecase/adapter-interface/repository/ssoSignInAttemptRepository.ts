import type { SsoSignInAttempt } from "../../../entity/ssoSignInAttempt";
export interface SsoSignInAttemptRepository {
  create(attempt: SsoSignInAttempt): Promise<void>;
  findByStateHash(stateHash: string): Promise<SsoSignInAttempt | null>;
  markConsumed(stateHash: string, consumedAt: string): Promise<boolean>;
}
