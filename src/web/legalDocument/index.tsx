import { LegalDocumentView } from "./adapter/presentation/LegalDocumentView";
import { useLegalDocumentEffectiveDate } from "./adapter/repository/useLegalDocumentEffectiveDate";
import { legalDocumentFieldsOf } from "./domain/legalDocumentFieldValues";
import {
  fillLegalDocumentLines,
  LEGAL_DOCUMENT_APPROVED_TEXTS,
  type LegalDocumentEffectiveDate,
  type LegalDocumentKind,
} from "./domain/legalDocumentLines";

const NOT_IN_FORCE_NOTICE =
  "この文書はまだ施行されていません。施行日が設定されるまで、利用の申込みは受け付けられません。";
const LOAD_FAILED_NOTICE =
  "施行日を読み込めませんでした。時間をおいて、このページを開き直してください。";

function noticeOf(effectiveDate: LegalDocumentEffectiveDate): string | null {
  switch (effectiveDate.status) {
    case "loading":
    case "set":
      return null;
    case "unset":
      return NOT_IN_FORCE_NOTICE;
    case "failed":
      return LOAD_FAILED_NOTICE;
  }
}

function LegalDocumentPage({ kind }: { kind: LegalDocumentKind }) {
  const effectiveDate = useLegalDocumentEffectiveDate();
  const lines = fillLegalDocumentLines(
    LEGAL_DOCUMENT_APPROVED_TEXTS[kind],
    legalDocumentFieldsOf(effectiveDate),
  );
  return (
    <LegalDocumentView
      title={lines[0]?.text ?? ""}
      notice={noticeOf(effectiveDate)}
      lines={lines.slice(1)}
    />
  );
}

export function TermsOfServicePage() {
  return <LegalDocumentPage kind="termsOfService" />;
}

export function PrivacyPolicyPage() {
  return <LegalDocumentPage kind="privacyPolicy" />;
}

export function SpecifiedCommercialTransactionPage() {
  return <LegalDocumentPage kind="specifiedCommercialTransactions" />;
}
