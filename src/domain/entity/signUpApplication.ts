import type {
  LegalDocumentConsentInput,
  LegalDocumentKind,
  LegalDocumentVersions,
} from "./legalDocument";
import { LEGAL_DOCUMENT_KINDS } from "./legalDocument";
import { DAY_MILLISECONDS, timeAfter } from "./token";

export const SIGN_UP_TOKEN_LIFETIME_MILLISECONDS = DAY_MILLISECONDS;

export type SignUpApplicationStatus = "pending" | "confirmed";

export type SignUpApplicationConsent = {
  documentKind: LegalDocumentKind;
  documentVersion: string;
  consentedAt: string;
};

export type SignUpApplication = {
  id: string;
  organizationName: string;
  ownerName: string;
  email: string;
  passwordHash: string;
  consents: SignUpApplicationConsent[];
  status: SignUpApplicationStatus;
  tokenHash: string;
  tokenExpiresAt: string;
  createdAt: string;
  confirmedAt: string | null;
};

export type SignUpConsentCheck = "ok" | "missing" | "outdated";

export function signUpConsentCheck(
  consents: LegalDocumentConsentInput[],
  versions: LegalDocumentVersions,
): SignUpConsentCheck {
  for (const kind of LEGAL_DOCUMENT_KINDS) {
    const consent = consents.find((item) => item.documentKind === kind);
    if (!consent) {
      return "missing";
    }
    if (consent.documentVersion !== versions[kind]) {
      return "outdated";
    }
  }
  return "ok";
}

export function signUpApplicationTokenIsExpired(
  application: SignUpApplication,
  now: Date,
): boolean {
  return new Date(application.tokenExpiresAt).getTime() <= now.getTime();
}

export function signUpTokenExpiresAt(now: Date): string {
  return timeAfter(now, SIGN_UP_TOKEN_LIFETIME_MILLISECONDS);
}
