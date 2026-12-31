import {
  type LegalDocumentEffectiveDateSetting,
  parseLegalDocumentEffectiveDate,
} from "../../../domain/entity/legalDocument";
import { responseJson } from "./response";

export const LEGAL_DOCUMENT_EFFECTIVE_DATE_PATH =
  "/api/legal-documents/effective-date";

export type LegalDocumentEffectiveDateEnv = {
  LEGAL_DOCUMENTS_EFFECTIVE_DATE?: string;
};

export function legalDocumentEffectiveDateSettingOf(
  env: LegalDocumentEffectiveDateEnv,
): LegalDocumentEffectiveDateSetting {
  return parseLegalDocumentEffectiveDate(
    env.LEGAL_DOCUMENTS_EFFECTIVE_DATE ?? null,
  );
}

export function legalDocumentEffectiveDateResponse(
  env: LegalDocumentEffectiveDateEnv,
): Response {
  const setting = legalDocumentEffectiveDateSettingOf(env);
  if (setting.status === "invalid") {
    throw new Error(
      `LEGAL_DOCUMENTS_EFFECTIVE_DATE is not a real YYYY-MM-DD date: ${setting.value}`,
    );
  }
  return responseJson({
    effectiveDate: setting.status === "set" ? setting.effectiveDate : null,
  });
}
