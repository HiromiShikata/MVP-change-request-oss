import { useEffect, useState } from "react";
import { apiRequest } from "@/web/shared/adapter/repository/apiClient";
import type { LegalDocumentEffectiveDate } from "../../domain/legalDocumentLines";

export function useLegalDocumentEffectiveDate(): LegalDocumentEffectiveDate {
  const [effectiveDate, setEffectiveDate] =
    useState<LegalDocumentEffectiveDate>({ status: "loading" });
  useEffect(() => {
    let active = true;
    apiRequest<{ effectiveDate: string | null }>(
      "GET",
      "/api/legal-documents/effective-date",
    )
      .then((body) => {
        if (!active) return;
        setEffectiveDate(
          body.effectiveDate === null
            ? { status: "unset" }
            : { status: "set", date: body.effectiveDate },
        );
      })
      .catch((error: unknown) => {
        console.error("legal document effective date was not loaded", error);
        if (active) setEffectiveDate({ status: "failed" });
      });
    return () => {
      active = false;
    };
  }, []);
  return effectiveDate;
}
