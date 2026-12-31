import { describe, expect, it } from "vitest";
import type { Env } from "@/worker/index";
import { handleRequest } from "@/worker/index";

function envWith(effectiveDate: string | undefined): Env {
  return {
    ASSETS: {} as Fetcher,
    DB: {} as D1Database,
    FILES: {} as R2Bucket,
    DRAFT_QUEUE: {} as Queue,
    LEGAL_DOCUMENTS_EFFECTIVE_DATE: effectiveDate,
  };
}

const effectiveDateRequest = new Request(
  "http://localhost:8787/api/legal-documents/effective-date",
);

describe("GET /api/legal-documents/effective-date", () => {
  it("serves the configured effective date without a sign-in", async () => {
    const response = await handleRequest(
      effectiveDateRequest,
      envWith("2027-04-01"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ effectiveDate: "2027-04-01" });
  });

  it("serves null while the effective date is not configured", async () => {
    const response = await handleRequest(
      effectiveDateRequest,
      envWith(undefined),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ effectiveDate: null });
  });
});
