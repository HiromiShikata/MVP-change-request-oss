import type { TwoFactorLoginChallenge } from "../../../entity/twoFactorLoginChallenge";

export interface TwoFactorLoginChallengeRepository {
  create(challenge: TwoFactorLoginChallenge): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<TwoFactorLoginChallenge | null>;
  markConsumed(tokenHash: string, consumedAt: string): Promise<boolean>;
}
