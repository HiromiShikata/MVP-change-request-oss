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

export type LegalDocumentEffectiveDateSetting =
  | { status: "set"; effectiveDate: string }
  | { status: "missing" }
  | { status: "invalid"; value: string };

const EFFECTIVE_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseLegalDocumentEffectiveDate(
  value: string | null,
): LegalDocumentEffectiveDateSetting {
  if (value === null || value.trim() === "") {
    return { status: "missing" };
  }
  const match = EFFECTIVE_DATE_PATTERN.exec(value);
  if (match === null) {
    return { status: "invalid", value };
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const calendarDate = new Date(Date.UTC(year, monthIndex, day));
  const isRealDate =
    calendarDate.getUTCFullYear() === year &&
    calendarDate.getUTCMonth() === monthIndex &&
    calendarDate.getUTCDate() === day;
  return isRealDate
    ? { status: "set", effectiveDate: value }
    : { status: "invalid", value };
}

export function legalDocumentVersionsOf(
  effectiveDate: string,
): LegalDocumentVersions {
  return Object.fromEntries(
    LEGAL_DOCUMENT_KINDS.map((kind) => [kind, effectiveDate]),
  ) as LegalDocumentVersions;
}
