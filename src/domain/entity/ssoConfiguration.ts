import { DomainError } from "./domainError";

export type SealedSsoClientSecret = { ciphertext: string };
export type SsoConfiguration = {
  tenantId: string;
  issuer: string;
  clientId: string;
  sealedClientSecret: SealedSsoClientSecret;
  allowedEmailDomains: string[];
  enabled: boolean;
  updatedAt: string;
};
export type SsoConfigurationView = Omit<SsoConfiguration, "sealedClientSecret">;

export function ssoIssuerParse(issuer: string): string {
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    throw new DomainError("invalid", "Issuerの形式が正しくありません");
  }
  const hostname = url.hostname.toLowerCase();
  const ipLiteral =
    hostname.startsWith("[") ||
    /^\d+(?:\.\d+){3}$/.test(hostname) ||
    hostname.includes(":");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !hostname.includes(".") ||
    ipLiteral ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".localdomain")
  ) {
    throw new DomainError("invalid", "Issuerの形式が正しくありません");
  }
  return issuer;
}

export function ssoEmailDomainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

export function ssoEmailDomainAllowed(
  email: string,
  allowedEmailDomains: string[],
): boolean {
  const domain = ssoEmailDomainOf(email);
  return allowedEmailDomains.some(
    (allowed) => domain === allowed.toLowerCase(),
  );
}
