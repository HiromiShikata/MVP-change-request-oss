import privacyPolicyText from "./approved-text/privacy-policy.txt?raw";
import specifiedCommercialTransactionsText from "./approved-text/specified-commercial-transactions.txt?raw";
import termsOfServiceText from "./approved-text/terms-of-service.txt?raw";

export const LEGAL_DOCUMENT_APPROVED_TEXTS = {
  termsOfService: termsOfServiceText,
  privacyPolicy: privacyPolicyText,
  specifiedCommercialTransactions: specifiedCommercialTransactionsText,
} as const;

export type LegalDocumentKind = keyof typeof LEGAL_DOCUMENT_APPROVED_TEXTS;

export type LegalDocumentEffectiveDate =
  | { status: "loading" }
  | { status: "set"; date: string }
  | { status: "unset" }
  | { status: "failed" };

export type LegalDocumentFields = {
  effectiveDate: LegalDocumentEffectiveDate;
  externalTransmissions: readonly string[];
  operatingEnvironment: string;
};

export type LegalDocumentLine = {
  number: number;
  text: string;
  items: readonly string[];
};

export const LEGAL_DOCUMENT_EFFECTIVE_DATE_FIELD = "[施行日]";
export const LEGAL_DOCUMENT_TRANSMISSION_FIELD =
  "[各サービスの外部送信先の一覧]";
export const LEGAL_DOCUMENT_OPERATING_ENVIRONMENT_FIELD =
  "[各サービスの動作環境]";

const TRANSMISSION_LIST_REFERENCE = "下記の一覧";

const BRACKETED_FIELD_PATTERN = /\[[^\]\r\n]*\]/;

export function formatLegalDocumentDate(effectiveDate: string): string {
  const [year, month, day] = effectiveDate.split("-").map(Number);
  return `${year}年${month}月${day}日`;
}

function effectiveDateText(effectiveDate: LegalDocumentEffectiveDate): string {
  switch (effectiveDate.status) {
    case "loading":
      return "確認中の日";
    case "set":
      return formatLegalDocumentDate(effectiveDate.date);
    case "unset":
    case "failed":
      return "未定の日";
  }
}

export function splitApprovedText(approvedText: string): string[] {
  return approvedText.split(/\r?\n/);
}

export function fillLegalDocumentLines(
  approvedText: string,
  fields: LegalDocumentFields,
): LegalDocumentLine[] {
  return splitApprovedText(approvedText).map((line, index) => {
    const withDate = line.replaceAll(
      LEGAL_DOCUMENT_EFFECTIVE_DATE_FIELD,
      effectiveDateText(fields.effectiveDate),
    );
    const hasTransmissionList = withDate.includes(
      LEGAL_DOCUMENT_TRANSMISSION_FIELD,
    );
    const filled = withDate
      .replaceAll(
        LEGAL_DOCUMENT_TRANSMISSION_FIELD,
        TRANSMISSION_LIST_REFERENCE,
      )
      .replaceAll(
        LEGAL_DOCUMENT_OPERATING_ENVIRONMENT_FIELD,
        fields.operatingEnvironment,
      );
    const unfilled = BRACKETED_FIELD_PATTERN.exec(filled);
    if (unfilled !== null) {
      throw new Error(`legal document field is not filled: ${unfilled[0]}`);
    }
    return {
      number: index + 1,
      text: filled,
      items: hasTransmissionList ? fields.externalTransmissions : [],
    };
  });
}
