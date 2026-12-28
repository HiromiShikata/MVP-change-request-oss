import { DomainError } from "./domainError";

export const TWO_FACTOR_MAX_FAILED_ATTEMPTS = 5;
export const TWO_FACTOR_LOCK_MILLISECONDS = 15 * 60 * 1000;

export type SealedTwoFactorSecret = { ciphertext: string };

export type TwoFactorCredential = {
  userId: string;
  sealedSecret: SealedTwoFactorSecret;
  enabledAt: string | null;
  lastUsedTimeStep: number | null;
  failedAttemptCount: number;
  lockedUntil: string | null;
  createdAt: string;
};

export function twoFactorCredentialIsEnabled(
  credential: TwoFactorCredential,
): boolean {
  return credential.enabledAt !== null;
}

export function twoFactorCredentialIsLocked(
  credential: TwoFactorCredential,
  now: Date,
): boolean {
  return (
    credential.lockedUntil !== null &&
    Date.parse(credential.lockedUntil) > now.getTime()
  );
}

export function twoFactorCredentialRequireUnlocked(
  credential: TwoFactorCredential,
  now: Date,
): void {
  if (twoFactorCredentialIsLocked(credential, now)) {
    throw new DomainError(
      "unavailable",
      "確認コードの失敗が続いたため、しばらく待ってから再度お試しください",
    );
  }
}

export function twoFactorCredentialAcceptsStep(
  credential: TwoFactorCredential,
  timeStep: number,
): boolean {
  return (
    credential.lastUsedTimeStep === null ||
    timeStep > credential.lastUsedTimeStep
  );
}

export function twoFactorCredentialAfterFailure(
  credential: TwoFactorCredential,
  now: Date,
): TwoFactorCredential {
  const failedAttemptCount = credential.failedAttemptCount + 1;
  if (failedAttemptCount < TWO_FACTOR_MAX_FAILED_ATTEMPTS) {
    return { ...credential, failedAttemptCount };
  }
  return {
    ...credential,
    failedAttemptCount,
    lockedUntil: new Date(
      now.getTime() + TWO_FACTOR_LOCK_MILLISECONDS,
    ).toISOString(),
  };
}

export function twoFactorCredentialAfterSuccess(
  credential: TwoFactorCredential,
  timeStep: number | null,
): TwoFactorCredential {
  return {
    ...credential,
    failedAttemptCount: 0,
    lockedUntil: null,
    lastUsedTimeStep: timeStep,
  };
}
