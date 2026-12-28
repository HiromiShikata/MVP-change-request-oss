export const LEGAL_DOCUMENT_KINDS = [
  "terms_of_service",
  "privacy_policy",
] as const;

export type LegalDocumentKind = (typeof LEGAL_DOCUMENT_KINDS)[number];

export type LegalDocumentVersions = Record<LegalDocumentKind, string>;

export type LegalDocumentConsentInput = {
  documentKind: LegalDocumentKind;
  documentVersion: string;
};
