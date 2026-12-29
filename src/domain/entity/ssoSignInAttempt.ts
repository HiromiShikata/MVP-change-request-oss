import { sha256Hex, tokenGenerate } from "./token";

export const SSO_SIGN_IN_ATTEMPT_LIFETIME_MILLISECONDS = 10 * 60 * 1000;
export type SsoSignInAttempt = {
  stateHash: string;
  tenantId: string;
  nonce: string;
  codeVerifier: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
};
export function pkceCodeVerifierGenerate(): string {
  return tokenGenerate();
}
export async function pkceCodeChallengeS256(
  codeVerifier: string,
): Promise<string> {
  const digest = await sha256Hex(codeVerifier);
  const bytes =
    digest.match(/.{2}/g)?.map((value) => Number.parseInt(value, 16)) ?? [];
  const base64 = btoa(String.fromCharCode(...bytes));
  return base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
