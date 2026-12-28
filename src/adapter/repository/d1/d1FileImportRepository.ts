import type { Organization } from "../../../domain/entity/organization";
import type {
  FileImport,
  FileImportKind,
  FileImportRepository,
  ImportedUser,
} from "../../../domain/usecase/adapter-interface/repository/fileImportRepository";

export class D1FileImportRepository implements FileImportRepository {
  constructor(private readonly database: D1Database) {}

  async exists(
    tenantId: string,
    kind: FileImportKind,
    sha256: string,
  ): Promise<boolean> {
    const row = await this.database
      .prepare(
        "SELECT id FROM file_imports WHERE tenant_id = ? AND kind = ? AND sha256 = ?",
      )
      .bind(tenantId, kind, sha256)
      .first();
    return row !== null;
  }

  async saveOrganizations(
    fileImport: FileImport,
    organizations: Organization[],
  ): Promise<void> {
    await this.database.batch([
      ...organizations.map((organization) =>
        this.database
          .prepare(
            "INSERT INTO organizations (id, tenant_id, name, code, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name",
          )
          .bind(
            organization.id,
            fileImport.tenantId,
            organization.name,
            organization.code,
            fileImport.importedAt,
          ),
      ),
      this.record(fileImport),
    ]);
  }

  async saveUsers(
    fileImport: FileImport,
    users: ImportedUser[],
  ): Promise<void> {
    const statements = users.flatMap((user) => {
      const upsert = user.isNew
        ? this.database
            .prepare(
              "INSERT INTO users (id, tenant_id, email, name, password_hash, status, is_super_admin, created_at) VALUES (?, ?, ?, ?, NULL, 'uninvited', 0, ?)",
            )
            .bind(
              user.id,
              fileImport.tenantId,
              user.email,
              user.name,
              fileImport.importedAt,
            )
        : this.database
            .prepare("UPDATE users SET name = ? WHERE id = ?")
            .bind(user.name, user.id);
      if (!user.organizationId) {
        return [upsert];
      }
      return [
        upsert,
        this.database
          .prepare(
            "UPDATE user_organizations SET is_primary = 0 WHERE user_id = ?",
          )
          .bind(user.id),
        this.database
          .prepare(
            "INSERT INTO user_organizations (id, user_id, organization_id, is_primary) VALUES (?, ?, ?, 1) ON CONFLICT(user_id, organization_id) DO UPDATE SET is_primary = 1",
          )
          .bind(crypto.randomUUID(), user.id, user.organizationId),
      ];
    });
    await this.database.batch([...statements, this.record(fileImport)]);
  }

  private record(fileImport: FileImport): D1PreparedStatement {
    return this.database
      .prepare(
        "INSERT INTO file_imports (id, tenant_id, kind, file_name, sha256, status, imported_at) VALUES (?, ?, ?, ?, ?, 'imported', ?)",
      )
      .bind(
        fileImport.id,
        fileImport.tenantId,
        fileImport.kind,
        fileImport.fileName,
        fileImport.sha256,
        fileImport.importedAt,
      );
  }
}
