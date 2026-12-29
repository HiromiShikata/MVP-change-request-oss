export type OpenIdConnectVerifiedClaims = {
  issuer: string;
  subject: string;
  audience: string[];
  authorizedParty: string | null;
  expiresAt: string;
  nonce: string | null;
  email: string | null;
  emailVerified: boolean;
};
export interface OpenIdConnectProvider {
  buildAuthorizationUrl(input: {
    issuer: string;
    clientId: string;
    redirectUri: string;
    state: string;
    nonce: string;
    codeChallenge: string;
  }): Promise<string>;
  exchangeCodeForVerifiedClaims(input: {
    issuer: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    code: string;
    codeVerifier: string;
  }): Promise<OpenIdConnectVerifiedClaims>;
}
