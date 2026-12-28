import type { Organization } from "../../../entity/organization";

export type FileImportKind = "organizations" | "users";

export type FileImport = {
  id: string;
  tenantId: string;
  kind: FileImportKind;
  fileName: string;
  sha256: string;
  importedAt: string;
};

export type ImportedUser = {
  id: string;
  email: string;
  name: string;
  organizationId: string | null;
  isNew: boolean;
};

export interface FileImportRepository {
  exists(
    tenantId: string,
    kind: FileImportKind,
    sha256: string,
  ): Promise<boolean>;
  saveOrganizations(
    fileImport: FileImport,
    organizations: Organization[],
  ): Promise<void>;
  saveUsers(fileImport: FileImport, users: ImportedUser[]): Promise<void>;
}
