import type {
  DocumentCreate,
  DocumentDetail,
  DocumentRepository,
  DocumentSummary,
} from "../../../domain/usecase/adapter-interface/repository/documentRepository";

type DocumentRow = {
  id: string;
  title: string;
  kind: "specification" | "change_record" | "public_notice";
  source_url: string | null;
  ingest_status: "succeeded" | "failed";
  ingest_error: string | null;
  file_name: string;
  created_at: string;
  stoppedAt: string | null;
  sectionCount: number;
};
export class D1DocumentRepository implements DocumentRepository {
  constructor(private readonly database: D1Database) {}
  private visibility(tenantId: string, actorId: string) {
    return `((NOT EXISTS (SELECT 1 FROM document_customer_systems x WHERE x.document_id=d.id) AND (EXISTS (SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND r.fixed=1) OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND rp.permission_code='document_management' AND NOT EXISTS (SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id)))) OR EXISTS (SELECT 1 FROM document_customer_systems x JOIN customer_systems s ON s.id=x.customer_system_id WHERE x.document_id=d.id AND d.tenant_id=s.tenant_id AND (EXISTS (SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND r.fixed=1) OR EXISTS (SELECT 1 FROM role_customers rc JOIN user_roles ur ON ur.role_id=rc.role_id JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND rp.permission_code='document_management' AND rc.customer_id=s.customer_id) OR EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=? AND r.tenant_id=? AND rp.permission_code='document_management' AND NOT EXISTS (SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id)))))`;
  }
  private async visibleRows(tenantId: string, actorId: string) {
    const sql = `SELECT d.id,d.title,d.kind,d.source_url,d.ingest_status,d.ingest_error,d.file_name,d.created_at,ds.stopped_at stoppedAt,(SELECT count(*) FROM document_sections s WHERE s.document_id=d.id) sectionCount FROM documents d LEFT JOIN document_stops ds ON ds.document_id=d.id WHERE d.tenant_id=? AND ${this.visibility(tenantId, actorId)} ORDER BY d.created_at DESC`;
    const args = [
      tenantId,
      actorId,
      tenantId,
      actorId,
      tenantId,
      actorId,
      tenantId,
      actorId,
      tenantId,
      actorId,
      tenantId,
    ];
    return (
      await this.database
        .prepare(sql)
        .bind(...args)
        .all<DocumentRow>()
    ).results;
  }
  private async summary(row: DocumentRow): Promise<DocumentSummary> {
    const ids = await this.database
      .prepare(
        "SELECT customer_system_id id FROM document_customer_systems WHERE document_id=? ORDER BY customer_system_id",
      )
      .bind(row.id)
      .all<{ id: string }>();
    return {
      id: row.id,
      title: row.title,
      kind: row.kind,
      sourceUrl: row.source_url,
      ingestStatus: row.ingest_status,
      ingestError: row.ingest_error,
      fileName: row.file_name,
      createdAt: row.created_at,
      sectionCount: row.sectionCount,
      customerSystemIds: ids.results.map((value) => value.id),
      stoppedAt: row.stoppedAt,
    };
  }
  async list(tenantId: string, actorId: string) {
    return Promise.all(
      (await this.visibleRows(tenantId, actorId)).map((row) =>
        this.summary(row),
      ),
    );
  }
  async findByHash(tenantId: string, sha256: string) {
    const row = await this.database
      .prepare(
        "SELECT d.id,d.title,d.kind,d.source_url,d.ingest_status,d.ingest_error,d.file_name,d.created_at,ds.stopped_at stoppedAt,(SELECT count(*) FROM document_sections s WHERE s.document_id=d.id) sectionCount FROM documents d LEFT JOIN document_stops ds ON ds.document_id=d.id WHERE d.tenant_id=? AND d.sha256=?",
      )
      .bind(tenantId, sha256)
      .first<DocumentRow>();
    return row ? this.detail(row) : null;
  }
  private async detail(row: DocumentRow): Promise<DocumentDetail> {
    const sections = await this.database
      .prepare(
        "SELECT id,location,body FROM document_sections WHERE document_id=? ORDER BY position",
      )
      .bind(row.id)
      .all<{ id: string; location: string; body: string }>();
    return { ...(await this.summary(row)), sections: sections.results };
  }
  async get(tenantId: string, actorId: string, id: string) {
    const row = (await this.visibleRows(tenantId, actorId)).find(
      (value) => value.id === id,
    );
    return row ? this.detail(row) : null;
  }
  async create(value: DocumentCreate) {
    const systemCount =
      value.customerSystemIds.length === 0
        ? 0
        : (
            await this.database
              .prepare(
                `SELECT count(*) count FROM customer_systems WHERE tenant_id=? AND id IN (${value.customerSystemIds.map(() => "?").join(",")})`,
              )
              .bind(value.tenantId, ...value.customerSystemIds)
              .first<{ count: number }>()
          )?.count;
    if (systemCount !== value.customerSystemIds.length)
      throw new Error("customer system is outside the tenant");
    await this.database
      .prepare(
        "INSERT INTO documents(id,tenant_id,title,kind,source_url,sha256,ingest_status,ingest_error,file_name,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        value.id,
        value.tenantId,
        value.title,
        value.kind,
        value.sourceUrl,
        value.sha256,
        value.ingestStatus,
        value.ingestError,
        value.fileName,
        value.createdAt,
      )
      .run();
    for (const [position, section] of value.sections.entries()) {
      await this.database
        .prepare(
          "INSERT INTO document_sections(id,tenant_id,document_id,position,location,body) VALUES(?,?,?,?,?,?)",
        )
        .bind(
          section.id,
          value.tenantId,
          value.id,
          position,
          section.location,
          section.body,
        )
        .run();
      await this.database
        .prepare(
          "INSERT INTO document_section_search(section_id,tenant_id,body) VALUES(?,?,?)",
        )
        .bind(section.id, value.tenantId, section.body)
        .run();
    }
    for (const systemId of value.customerSystemIds)
      await this.database
        .prepare(
          "INSERT INTO document_customer_systems(id,document_id,customer_system_id) VALUES(?,?,?)",
        )
        .bind(crypto.randomUUID(), value.id, systemId)
        .run();
    const row = await this.database
      .prepare(
        "SELECT d.id,d.title,d.kind,d.source_url,d.ingest_status,d.ingest_error,d.file_name,d.created_at,ds.stopped_at stoppedAt, (SELECT count(*) FROM document_sections s WHERE s.document_id=d.id) sectionCount FROM documents d LEFT JOIN document_stops ds ON ds.document_id=d.id WHERE d.id=? AND d.tenant_id=?",
      )
      .bind(value.id, value.tenantId)
      .first<DocumentRow>();
    return this.detail(row as DocumentRow);
  }
  async setStopped(
    tenantId: string,
    actorId: string,
    id: string,
    stopped: boolean,
    at: string,
  ) {
    const current = await this.get(tenantId, actorId, id);
    if (!current) return null;
    await this.database
      .prepare(
        stopped
          ? "INSERT OR IGNORE INTO document_stops(document_id,stopped_at) SELECT id,? FROM documents WHERE id=? AND tenant_id=?"
          : "DELETE FROM document_stops WHERE document_id=? AND document_id IN (SELECT id FROM documents WHERE id=? AND tenant_id=?)",
      )
      .bind(...(stopped ? [at, id, tenantId] : [id, id, tenantId]))
      .run();
    return this.get(tenantId, actorId, id);
  }
  async relink(
    tenantId: string,
    actorId: string,
    id: string,
    systemIds: string[],
  ) {
    const current = await this.get(tenantId, actorId, id);
    if (!current) return null;
    const systemCount =
      systemIds.length === 0
        ? 0
        : (
            await this.database
              .prepare(
                `SELECT count(*) count FROM customer_systems WHERE tenant_id=? AND id IN (${systemIds.map(() => "?").join(",")})`,
              )
              .bind(tenantId, ...systemIds)
              .first<{ count: number }>()
          )?.count;
    if (systemCount !== systemIds.length)
      throw new Error("customer system is outside the tenant");
    await this.database
      .prepare(
        "DELETE FROM document_customer_systems WHERE document_id=? AND document_id IN (SELECT id FROM documents WHERE id=? AND tenant_id=?)",
      )
      .bind(id, id, tenantId)
      .run();
    for (const systemId of systemIds)
      await this.database
        .prepare(
          "INSERT INTO document_customer_systems(id,document_id,customer_system_id) SELECT ?,d.id,? FROM documents d JOIN customer_systems s ON s.tenant_id=d.tenant_id WHERE d.id=? AND d.tenant_id=? AND s.id=?",
        )
        .bind(crypto.randomUUID(), systemId, id, tenantId, systemId)
        .run();
    return this.get(tenantId, actorId, id);
  }
}
