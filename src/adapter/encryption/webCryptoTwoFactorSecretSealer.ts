import type { SealedTwoFactorSecret } from "../../domain/entity/twoFactorCredential";
import type { TwoFactorSecretSealer } from "../../domain/usecase/adapter-interface/twoFactorSecretSealer";
import type { WebCryptoAes256GcmCipher } from "./webCryptoAes256GcmCipher";

export class WebCryptoTwoFactorSecretSealer implements TwoFactorSecretSealer {
  constructor(private readonly cipher: WebCryptoAes256GcmCipher) {}

  async seal(secretBase32: string): Promise<SealedTwoFactorSecret> {
    return { ciphertext: await this.cipher.seal(secretBase32) };
  }

  async open(sealed: SealedTwoFactorSecret): Promise<string> {
    return this.cipher.open(sealed.ciphertext);
  }
}
