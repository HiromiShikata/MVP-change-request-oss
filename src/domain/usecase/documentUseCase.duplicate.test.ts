import { describe, expect, it, vi } from "vitest";

import type { Actor } from "../entity/actor";
import type { Dependencies } from "./dependencies";
import { documentCreate } from "./documentUseCase";

const uploader: Actor = {
  id: "uploader-a",
  name: "Uploader A",
  email: "uploader-a@example.com",
  tenantId: "tenant-a",
  tenantName: "Tenant A",
  isSuperAdmin: false,
  isOwner: false,
  permissions: ["document_management"],
};

const existingDocument = {
  id: "document-existing",
  title: "Existing document",
  kind: "specification",
  sourceUrl: null,
  ingestStatus: "succeeded",
  ingestError: null,
  fileName: "existing.md",
  createdAt: "2026-12-01T00:00:00.000Z",
  sectionCount: 1,
  sections: [{ id: "section-1", location: "本文", body: "CONFIDENTIAL BODY" }],
  customerSystemIds: ["system-confidential"],
};

function dependenciesWith(visible: boolean) {
  const documents = {
    findByHash: vi.fn(async () => existingDocument),
    get: vi.fn(async () => (visible ? existingDocument : null)),
    create: vi.fn(),
  };
  const files = { put: vi.fn() };
  const customerSystems = {
    unrestricted: vi.fn(async () => true),
    customerAllowed: vi.fn(async () => true),
  };
  const dependencies = {
    documents,
    files,
    customerSystems,
    now: () => new Date("2027-01-01T00:00:00.000Z"),
  } as unknown as Dependencies;
  return { dependencies, documents, files };
}

const uploadInput = {
  bytes: new TextEncoder().encode("same content as an existing document"),
  fileName: "upload.md",
  title: "Upload",
  kind: "specification" as const,
  sourceUrl: null,
  customerSystemIds: [],
};

describe("duplicate document upload response", () => {
  it("does not return the body or customer systems of a document the uploader cannot view", async () => {
    const { dependencies, documents, files } = dependenciesWith(false);

    const result = await documentCreate(dependencies, uploader, uploadInput);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("CONFIDENTIAL BODY");
    expect(serialized).not.toContain("system-confidential");
    expect(serialized).not.toContain("document-existing");
    expect("duplicate" in result).toBe(true);
    expect(documents.get).toHaveBeenCalledWith(
      "tenant-a",
      uploader.id,
      "document-existing",
    );
    expect(documents.create).not.toHaveBeenCalled();
    expect(files.put).not.toHaveBeenCalled();
  });

  it("returns the existing document to an uploader who can view it", async () => {
    const { dependencies } = dependenciesWith(true);

    const result = await documentCreate(dependencies, uploader, uploadInput);

    expect("duplicate" in result).toBe(true);
    expect(result.id).toBe("document-existing");
    expect(result.customerSystemIds).toEqual(["system-confidential"]);
  });
});
