import { sha256Hex } from "./token";

export const TWO_FACTOR_RECOVERY_CODE_COUNT = 10;

const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CHARACTERS_PER_CODE = 10;
const CHARACTERS_PER_HALF = 5;

function recoveryCodeOne(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CHARACTERS_PER_CODE));
  const characters = Array.from(bytes, (byte) =>
    RECOVERY_CODE_ALPHABET.charAt(byte & 31),
  ).join("");
  return `${characters.slice(0, CHARACTERS_PER_HALF)}-${characters.slice(CHARACTERS_PER_HALF)}`;
}

export function twoFactorRecoveryCodesGenerate(): string[] {
  const codes = new Set<string>();
  while (codes.size < TWO_FACTOR_RECOVERY_CODE_COUNT) {
    codes.add(recoveryCodeOne());
  }
  return [...codes];
}

export function twoFactorRecoveryCodeNormalize(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function twoFactorRecoveryCodeHash(code: string): Promise<string> {
  return sha256Hex(twoFactorRecoveryCodeNormalize(code));
}

export type TwoFactorRecoveryCode = {
  userId: string;
  codeHash: string;
  usedAt: string | null;
};
