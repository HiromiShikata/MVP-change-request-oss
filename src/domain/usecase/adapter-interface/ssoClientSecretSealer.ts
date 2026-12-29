import type { SealedSsoClientSecret } from "../../entity/ssoConfiguration";
export interface SsoClientSecretSealer {
  seal(clientSecret: string): Promise<SealedSsoClientSecret>;
  open(sealed: SealedSsoClientSecret): Promise<string>;
}
