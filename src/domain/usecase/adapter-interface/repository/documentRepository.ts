import type { DocumentKind } from "../draftingModel";
export type DocumentSection = {
  id: string;
  documentId: string;
  documentTitle: string;
  documentKind: DocumentKind;
  sourceUrl: string | null;
  location: string;
  body: string;
};
export type DocumentSummary = {
  id: string;
  title: string;
  kind: DocumentKind;
  sourceUrl: string | null;
  ingestStatus: "succeeded" | "failed";
  ingestError: string | null;
  fileName: string;
  createdAt: string;
  sectionCount: number;
  customerSystemIds: string[];
  stoppedAt: string | null;
};
export type DocumentDetail = DocumentSummary & {
  sections: Array<{ id: string; location: string; body: string }>;
};
export type DocumentCreate = {
  id: string;
  tenantId: string;
  title: string;
  kind: DocumentKind;
  sourceUrl: string | null;
  sha256: string;
  ingestStatus: "succeeded" | "failed";
  ingestError: string | null;
  fileName: string;
  createdAt: string;
  sections: Array<{ id: string; location: string; body: string }>;
  customerSystemIds: string[];
};
export interface DocumentRepository {
  findByHash(tenantId: string, sha256: string): Promise<DocumentDetail | null>;
  create(value: DocumentCreate): Promise<DocumentDetail>;
  list(tenantId: string, actorId: string): Promise<DocumentSummary[]>;
  get(
    tenantId: string,
    actorId: string,
    id: string,
  ): Promise<DocumentDetail | null>;
  relink(
    tenantId: string,
    actorId: string,
    id: string,
    systemIds: string[],
  ): Promise<DocumentDetail | null>;
  setStopped(
    tenantId: string,
    actorId: string,
    id: string,
    stopped: boolean,
    at: string,
  ): Promise<DocumentDetail | null>;
}
