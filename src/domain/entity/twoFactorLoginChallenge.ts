export const TWO_FACTOR_LOGIN_CHALLENGE_LIFETIME_MILLISECONDS = 5 * 60 * 1000;

export type TwoFactorLoginChallenge = {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
};

export function twoFactorLoginChallengeIsOpen(
  challenge: TwoFactorLoginChallenge,
  now: Date,
): boolean {
  return (
    challenge.consumedAt === null &&
    Date.parse(challenge.expiresAt) > now.getTime()
  );
}
