import type { LegalDocumentKind } from "./legalDocument";

export type UserConsent = {
  id: string;
  userId: string;
  documentKind: LegalDocumentKind;
  documentVersion: string;
  consentedAt: string;
};
