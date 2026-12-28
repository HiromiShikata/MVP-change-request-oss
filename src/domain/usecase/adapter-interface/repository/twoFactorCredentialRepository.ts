import type { TwoFactorCredential } from "../../../entity/twoFactorCredential";

export interface TwoFactorCredentialRepository {
  findByUserId(userId: string): Promise<TwoFactorCredential | null>;
  save(credential: TwoFactorCredential): Promise<void>;
  tryAcceptTimeStep(userId: string, timeStep: number): Promise<boolean>;
  recordFailure(userId: string, now: Date): Promise<number>;
  resetFailures(userId: string): Promise<void>;
  delete(userId: string): Promise<void>;
}
