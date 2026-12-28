import type { SealedTwoFactorSecret } from "../../entity/twoFactorCredential";

export interface TwoFactorSecretSealer {
  seal(secretBase32: string): Promise<SealedTwoFactorSecret>;
  open(sealed: SealedTwoFactorSecret): Promise<string>;
}
