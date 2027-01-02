import type {
  ChangeRequestRecord,
  ChangeRequestRepository,
  CustomerSystemSummary,
  DraftQuotaReservation,
  Section,
} from "../../../domain/usecase/adapter-interface/repository/changeRequestRepository";
import type { DocumentCreate } from "../../../domain/usecase/adapter-interface/repository/documentRepository";

type CustomerRow = { id: string; name: string; status: "active" | "inactive" };
type CustomerSystemRow = {
  id: string;
  customerId: string;
  customerName: string;
  name: string;
  product: string | null;
  version: string | null;
};
type PermissionRow = {
  isSuperAdmin: boolean;
  owner: boolean;
  unlimited: boolean;
  allowed: boolean;
};
type DocumentRow = {
  id: string;
  title: string;
  kind: string;
  source_url: string | null;
  ingest_status: string;
  ingest_error: string | null;
  file_name: string;
  created_at: string;
  sectionCount: number;
  sha256?: string;
};
type SectionRow = { id: string; location: string; body: string };

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new Error("保存したデータが見つかりません");
  return value;
}

type SectionSearchRow = {
  id: string;
  documentId: string;
  documentTitle: string;
  documentKind: Section["documentKind"];
  sourceUrl: string | null;
  location: string;
  body: string;
};

type MatchedSectionRow = SectionSearchRow & {
  position: number;
  [termFlag: `term${number}`]: number;
};

function countOccurrences(body: string, term: string): number {
  const lowerBody = body.toLowerCase();
  const lowerTerm = term.toLowerCase();
  let count = 0;
  let index = lowerBody.indexOf(lowerTerm);
  while (lowerTerm.length > 0 && index !== -1) {
    count += 1;
    index = lowerBody.indexOf(lowerTerm, index + lowerTerm.length);
  }
  return count;
}

function rankSectionRows(
  rows: MatchedSectionRow[],
  terms: string[],
): Section[] {
  const termWeights = terms.map((_, index) => {
    const documentFrequency = rows.filter(
      (row) => row[`term${index}`] === 1,
    ).length;
    return documentFrequency === 0
      ? 0
      : Math.log(rows.length / documentFrequency);
  });
  const scored = rows.map((row) => {
    const score = termWeights.reduce(
      (total, weight, index) =>
        total + (row[`term${index}`] === 1 ? weight : 0),
      0,
    );
    const occurrences = terms.reduce(
      (total, term) => total + countOccurrences(row.body, term),
      0,
    );
    return {
      row,
      score,
      density: occurrences / Math.max(1, [...row.body].length),
    };
  });
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.density - a.density ||
      a.row.position - b.row.position ||
      (a.row.id < b.row.id ? 1 : a.row.id > b.row.id ? -1 : 0),
  );
  const chunksPerLocation = new Map<string, number>();
  const ranked: Section[] = [];
  for (const { row } of scored) {
    if (ranked.length === 8) break;
    const key = JSON.stringify([row.documentId, row.location]);
    const chunks = chunksPerLocation.get(key) ?? 0;
    if (chunks >= 2) continue;
    chunksPerLocation.set(key, chunks + 1);
    ranked.push({
      id: row.id,
      documentId: row.documentId,
      documentTitle: row.documentTitle,
      documentKind: row.documentKind,
      sourceUrl: row.sourceUrl,
      location: row.location,
      body: row.body,
    });
  }
  return ranked;
}

export class D1ChangeRequestRepository implements ChangeRequestRepository {
  constructor(private readonly database: D1Database) {}
  async customerList(tenantId: string, _all: boolean) {
    const rows = await this.database
      .prepare(
        "SELECT id,name,status FROM customers WHERE tenant_id=? ORDER BY name",
      )
      .bind(tenantId)
      .all<CustomerRow>();
    const systems = await this.database
      .prepare(
        "SELECT s.id,s.customer_id customerId,c.name customerName,s.name,s.product,s.version FROM customer_systems s JOIN customers c ON c.id=s.customer_id WHERE s.tenant_id=? ORDER BY s.name",
      )
      .bind(tenantId)
      .all<CustomerSystemRow>();
    return rows.results.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      systems: systems.results
        .filter((s) => s.customerId === c.id)
        .map((s) => ({ ...s, customerId: c.id })),
    }));
  }
  async customerGet(tenantId: string, id: string) {
    return (
      (await this.customerList(tenantId, true)).find((v) => v.id === id) ?? null
    );
  }
  async customerCreate(
    tenantId: string,
    name: string,
    status: "active" | "inactive",
  ) {
    const id = crypto.randomUUID();
    await this.database
      .prepare(
        "INSERT INTO customers(id,tenant_id,name,status,created_at) VALUES(?,?,?,?,?)",
      )
      .bind(id, tenantId, name, status, new Date().toISOString())
      .run();
    return required(await this.customerGet(tenantId, id));
  }
  async customerUpdate(
    tenantId: string,
    id: string,
    name: string,
    status: "active" | "inactive",
  ) {
    await this.database
      .prepare(
        "UPDATE customers SET name=?,status=? WHERE id=? AND tenant_id=?",
      )
      .bind(name, status, id, tenantId)
      .run();
    return required(await this.customerGet(tenantId, id));
  }
  async systemCreate(
    tenantId: string,
    customerId: string,
    name: string,
    product: string | null,
    version: string | null,
  ) {
    const id = crypto.randomUUID();
    await this.database
      .prepare(
        "INSERT INTO customer_systems(id,customer_id,tenant_id,name,product,version) VALUES(?,?,?,?,?,?)",
      )
      .bind(id, customerId, tenantId, name, product, version)
      .run();
    return required((await this.systems(tenantId)).find((v) => v.id === id));
  }
  async systemUpdate(
    tenantId: string,
    id: string,
    name: string,
    product: string | null,
    version: string | null,
  ) {
    await this.database
      .prepare(
        "UPDATE customer_systems SET name=?,product=?,version=? WHERE id=? AND tenant_id=?",
      )
      .bind(name, product, version, id, tenantId)
      .run();
    return (await this.systems(tenantId)).find((v) => v.id === id) ?? null;
  }
  async systems(tenantId: string) {
    return (
      await this.database
        .prepare(
          "SELECT s.id,s.customer_id customerId,c.name customerName,s.name,s.product,s.version FROM customer_systems s JOIN customers c ON c.id=s.customer_id WHERE s.tenant_id=? ORDER BY c.name,s.name",
        )
        .bind(tenantId)
        .all<CustomerSystemSummary>()
    ).results;
  }
  async customerAllowed(tenantId: string, actorId: string, customerId: string) {
    const row = await this.database
      .prepare(
        "SELECT u.is_super_admin isSuperAdmin, EXISTS(SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=u.id AND r.tenant_id=u.tenant_id AND r.fixed=1) owner, EXISTS(SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=u.id AND rp.permission_code='customer_management' AND NOT EXISTS(SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id)) unlimited, EXISTS(SELECT 1 FROM customers c WHERE c.id=? AND c.tenant_id=u.tenant_id) AND EXISTS(SELECT 1 FROM roles r JOIN user_roles ur ON ur.role_id=r.id JOIN role_customers rc ON rc.role_id=r.id WHERE ur.user_id=u.id AND rc.customer_id=?) allowed FROM users u WHERE u.id=? AND u.tenant_id=?",
      )
      .bind(customerId, customerId, actorId, tenantId)
      .first<PermissionRow>();
    return (
      !!row && (row.isSuperAdmin || row.owner || row.unlimited || row.allowed)
    );
  }
  async documentList(tenantId: string, actorId: string) {
    const rows = await this.database
      .prepare(
        "SELECT d.*, (SELECT count(*) FROM document_sections s WHERE s.document_id=d.id) sectionCount FROM documents d WHERE d.tenant_id=? AND (NOT EXISTS(SELECT 1 FROM document_customer_systems x WHERE x.document_id=d.id) OR EXISTS(SELECT 1 FROM document_customer_systems x JOIN customer_systems s ON s.id=x.customer_system_id WHERE x.document_id=d.id AND s.tenant_id=d.tenant_id AND (EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.is_super_admin=0) AND (EXISTS(SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.id=? AND r.fixed=1) OR EXISTS(SELECT 1 FROM role_customers rc JOIN user_roles ur ON ur.role_id=rc.role_id WHERE ur.user_id=? AND rc.customer_id=s.customer_id))))) ORDER BY d.created_at DESC",
      )
      .bind(tenantId, actorId, actorId, actorId)
      .all<DocumentRow>();
    return Promise.all(
      rows.results.map(async (d) => ({
        id: d.id,
        title: d.title,
        kind: d.kind,
        sourceUrl: d.source_url,
        ingestStatus: d.ingest_status,
        ingestError: d.ingest_error,
        fileName: d.file_name,
        createdAt: d.created_at,
        sectionCount: d.sectionCount,
        customerSystemIds: (
          await this.database
            .prepare(
              "SELECT customer_system_id id FROM document_customer_systems WHERE document_id=?",
            )
            .bind(d.id)
            .all<{ id: string }>()
        ).results.map((v) => v.id),
      })),
    );
  }
  async documentGet(tenantId: string, actorId: string, id: string) {
    const list = await this.documentList(tenantId, actorId);
    const d = list.find((v) => v.id === id);
    if (!d) return null;
    const sections = (
      await this.database
        .prepare(
          "SELECT id,location,body FROM document_sections WHERE document_id=? ORDER BY position",
        )
        .bind(id)
        .all<SectionRow>()
    ).results;
    return { ...d, sections };
  }
  async documentByHash(tenantId: string, sha256: string) {
    return (
      (await this.database
        .prepare("SELECT * FROM documents WHERE tenant_id=? AND sha256=?")
        .bind(tenantId, sha256)
        .first<DocumentRow>()) ?? null
    );
  }
  async documentCreate(value: DocumentCreate) {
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
      .prepare("INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?,?)")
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
    for (const [position, s] of value.sections.entries()) {
      await this.database
        .prepare("INSERT INTO document_sections VALUES(?,?,?,?,?,?)")
        .bind(s.id, value.tenantId, value.id, position, s.location, s.body)
        .run();
      await this.database
        .prepare("INSERT INTO document_section_search VALUES(?,?,?)")
        .bind(s.id, value.tenantId, s.body)
        .run();
    }
    for (const id of value.customerSystemIds)
      await this.database
        .prepare("INSERT INTO document_customer_systems VALUES(?,?,?)")
        .bind(crypto.randomUUID(), value.id, id)
        .run();
    return this.documentGet(value.tenantId, "", value.id);
  }
  async documentRelink(
    tenantId: string,
    _actorId: string,
    id: string,
    systemIds: string[],
  ) {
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
        "DELETE FROM document_customer_systems WHERE document_id=? AND document_id IN (SELECT id FROM documents WHERE tenant_id=?)",
      )
      .bind(id, tenantId)
      .run();
    for (const s of systemIds)
      await this.database
        .prepare(
          "INSERT INTO document_customer_systems(id,document_id,customer_system_id) SELECT ?,d.id,s.id FROM documents d JOIN customer_systems s ON s.tenant_id=d.tenant_id WHERE d.id=? AND d.tenant_id=? AND s.id=?",
        )
        .bind(crypto.randomUUID(), id, tenantId, s)
        .run();
    return this.documentGet(tenantId, "", id);
  }
  async sectionSearch(
    query: { tenantId: string; customerSystemId: string | null },
    text: string,
  ) {
    const searchTerms = text.trim()
      ? [...new Set(text.trim().split(/\s+/))]
      : [""];
    const rows = await this.database
      .prepare(
        `WITH RECURSIVE matched AS (SELECT s.id,s.document_id documentId,d.title documentTitle,d.kind documentKind,d.source_url sourceUrl,s.location,s.body,s.position,t.key termIndex FROM document_sections s JOIN documents d ON d.id=s.document_id JOIN json_each(?) t ON instr(lower(s.body), lower(t.value)) > 0 WHERE d.tenant_id=? AND d.ingest_status='succeeded' AND NOT EXISTS(SELECT 1 FROM document_stops ds WHERE ds.document_id=d.id) AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM document_customer_systems x WHERE x.document_id=d.id)) OR (? IS NOT NULL AND EXISTS(SELECT 1 FROM document_customer_systems x WHERE x.document_id=d.id AND x.customer_system_id=?)))), weighted AS (SELECT *,COUNT(*) OVER (PARTITION BY termIndex) frequency FROM matched), numbered AS (SELECT *,ROW_NUMBER() OVER (PARTITION BY id ORDER BY termIndex) termNumber,COUNT(*) OVER (PARTITION BY id) termCount FROM weighted), scored(id,termNumber,rarity) AS (SELECT id,termNumber,1.0 / frequency FROM numbered WHERE termNumber=1 UNION ALL SELECT n.id,n.termNumber,scored.rarity + 1.0 / n.frequency FROM scored JOIN numbered n ON n.id=scored.id AND n.termNumber=scored.termNumber+1), flags AS (SELECT id,json_group_array(termIndex) termIndices FROM numbered GROUP BY id) SELECT n.id,n.documentId,n.documentTitle,n.documentKind,n.sourceUrl,n.location,n.body,n.position,flags.termIndices FROM numbered n JOIN scored ON scored.id=n.id AND scored.termNumber=n.termNumber JOIN flags ON flags.id=n.id WHERE n.termNumber=n.termCount ORDER BY scored.rarity DESC,n.position ASC,n.id DESC LIMIT 1000`,
      )
      .bind(
        JSON.stringify(searchTerms),
        query.tenantId,
        query.customerSystemId,
        query.customerSystemId,
        query.customerSystemId,
      )
      .all<SectionSearchRow & { position: number; termIndices: string }>();
    const matchedRows: MatchedSectionRow[] = rows.results.map((row) => {
      const flags = Object.fromEntries(
        (JSON.parse(row.termIndices) as number[]).map((index) => [
          `term${index}`,
          1,
        ]),
      );
      return { ...row, ...flags };
    });
    return rankSectionRows(matchedRows, searchTerms);
  }
  async changeRequestList(tenantId: string, _actorId: string) {
    return (
      await this.database
        .prepare(
          "SELECT cr.id,cr.title,cr.customer_system_id customerSystemId,cr.received_on receivedOn,cr.status,c.name customerName,s.name systemName,cr.assigned_user_id assignedUserId,u.name assignedUserName FROM change_requests cr LEFT JOIN customer_systems s ON s.id=cr.customer_system_id AND s.tenant_id=cr.tenant_id LEFT JOIN customers c ON c.id=s.customer_id AND c.tenant_id=cr.tenant_id LEFT JOIN users u ON u.id=cr.assigned_user_id AND u.tenant_id=cr.tenant_id WHERE cr.tenant_id=? ORDER BY cr.created_at DESC",
        )
        .bind(tenantId)
        .all<any>()
    ).results;
  }
  async changeRequestCreate(value: any) {
    await this.database
      .prepare("INSERT INTO change_requests VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(
        value.id,
        value.tenantId,
        value.customerSystemId,
        value.assignedUserId,
        value.title,
        value.body,
        value.receivedOn,
        value.status,
        value.createdAt,
      )
      .run();
    return value;
  }
  async changeRequestGet(tenantId: string, _actorId: string, id: string) {
    const r = await this.database
      .prepare(
        "SELECT cr.id,cr.title,cr.body,cr.received_on receivedOn,cr.status,cr.customer_system_id customerSystemId,c.name customerName,s.name systemName,cr.assigned_user_id assignedUserId,u.name assignedUserName FROM change_requests cr LEFT JOIN customer_systems s ON s.id=cr.customer_system_id AND s.tenant_id=cr.tenant_id LEFT JOIN customers c ON c.id=s.customer_id AND c.tenant_id=cr.tenant_id LEFT JOIN users u ON u.id=cr.assigned_user_id AND u.tenant_id=cr.tenant_id WHERE cr.tenant_id=? AND cr.id=?",
      )
      .bind(tenantId, id)
      .first<any>();
    if (!r) return null;
    const items = (
      await this.database
        .prepare(
          "SELECT i.id,i.category,i.content,CASE WHEN m.item_id IS NULL THEN 'ai' ELSE 'manual' END origin,i.review_status reviewStatus,i.effort_days effortDays FROM change_request_items i LEFT JOIN change_request_manual_items m ON m.tenant_id=i.tenant_id AND m.item_id=i.id WHERE i.tenant_id=? AND i.change_request_id=? ORDER BY i.position",
        )
        .bind(tenantId, id)
        .all<any>()
    ).results;
    for (const item of items) {
      item.sections = (
        await this.database
          .prepare(
            "SELECT s.id,s.document_id documentId,d.title documentTitle,d.source_url sourceUrl,s.location,s.body,COALESCE(q.quote, '') quote FROM change_request_item_document_sections x LEFT JOIN change_request_item_section_quotes q ON q.change_request_item_id=x.change_request_item_id AND q.document_section_id=x.document_section_id JOIN document_sections s ON s.id=x.document_section_id JOIN documents d ON d.id=s.document_id WHERE x.change_request_item_id=?",
          )
          .bind(item.id)
          .all<any>()
      ).results;
    }
    r.items = items;
    r.histories = (
      await this.database
        .prepare(
          "SELECT h.action,u.name userName,h.occurred_at occurredAt FROM change_request_histories h LEFT JOIN users u ON u.id=h.user_id AND u.tenant_id=h.tenant_id WHERE h.tenant_id=? AND h.change_request_id=? ORDER BY h.occurred_at",
        )
        .bind(tenantId, id)
        .all<any>()
    ).results;
    r.effortVisible = false;
    return r;
  }
  async changeRequestUpdateStatus(
    tenantId: string,
    id: string,
    status: string,
  ) {
    await this.database
      .prepare("UPDATE change_requests SET status=? WHERE tenant_id=? AND id=?")
      .bind(status, tenantId, id)
      .run();
  }
  async changeRequestReplaceItems(tenantId: string, id: string, items: any[]) {
    const replaceable =
      "tenant_id=? AND change_request_id=? AND review_status<>'confirmed' AND NOT EXISTS (SELECT 1 FROM change_request_manual_items WHERE change_request_manual_items.tenant_id=change_request_items.tenant_id AND change_request_manual_items.item_id=change_request_items.id)";
    await this.database
      .prepare(
        `DELETE FROM change_request_item_section_quotes WHERE change_request_item_id IN (SELECT id FROM change_request_items WHERE ${replaceable})`,
      )
      .bind(tenantId, id)
      .run();
    await this.database
      .prepare(
        `DELETE FROM change_request_item_document_sections WHERE change_request_item_id IN (SELECT id FROM change_request_items WHERE ${replaceable})`,
      )
      .bind(tenantId, id)
      .run();
    await this.database
      .prepare(`DELETE FROM change_request_items WHERE ${replaceable}`)
      .bind(tenantId, id)
      .run();
    const next = await this.database
      .prepare(
        "SELECT COALESCE(MAX(position)+1,0) next FROM change_request_items WHERE tenant_id=? AND change_request_id=?",
      )
      .bind(tenantId, id)
      .first<{ next: number }>();
    const firstPosition = next?.next ?? 0;
    for (const [index, item] of items.entries()) {
      const itemId = crypto.randomUUID();
      await this.database
        .prepare(
          "INSERT INTO change_request_items (id, tenant_id, change_request_id, position, category, content, review_status, effort_days) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(
          itemId,
          tenantId,
          id,
          firstPosition + index,
          item.category,
          item.content,
          "unreviewed",
          item.effortDays,
        )
        .run();
      for (const sectionId of item.sectionIds) {
        const statements = [
          this.database
            .prepare(
              "INSERT INTO change_request_item_document_sections VALUES(?,?,?)",
            )
            .bind(crypto.randomUUID(), itemId, sectionId),
        ];
        const quote = item.quotes?.[sectionId];
        if (quote)
          statements.push(
            this.database
              .prepare(
                "INSERT INTO change_request_item_section_quotes VALUES(?,?,?)",
              )
              .bind(itemId, sectionId, quote),
          );
        await this.database.batch(statements);
      }
    }
  }
  async changeRequestAddItem(
    tenantId: string,
    id: string,
    item: { category: string; content: string },
  ) {
    const next = await this.database
      .prepare(
        "SELECT COALESCE(MAX(position)+1,0) next FROM change_request_items WHERE tenant_id=? AND change_request_id=?",
      )
      .bind(tenantId, id)
      .first<{ next: number }>();
    const itemId = crypto.randomUUID();
    await this.database.batch([
      this.database
        .prepare(
          "INSERT INTO change_request_items (id, tenant_id, change_request_id, position, category, content, review_status, effort_days) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(
          itemId,
          tenantId,
          id,
          next?.next ?? 0,
          item.category,
          item.content,
          "unreviewed",
          null,
        ),
      this.database
        .prepare(
          "INSERT INTO change_request_manual_items (tenant_id, item_id) VALUES(?,?)",
        )
        .bind(tenantId, itemId),
    ]);
    return this.item(tenantId, id, itemId);
  }
  async changeRequestAddHistory(
    tenantId: string,
    id: string,
    userId: string | null,
    action: string,
  ) {
    await this.database
      .prepare("INSERT INTO change_request_histories VALUES(?,?,?,?,?,?)")
      .bind(
        crypto.randomUUID(),
        tenantId,
        id,
        userId,
        action,
        new Date().toISOString(),
      )
      .run();
  }
  async changeRequestMonthlyDraftRequests(
    tenantId: string,
    monthStart: string,
  ) {
    const row = await this.database
      .prepare(
        "SELECT count(*) count FROM change_request_histories WHERE tenant_id=? AND action='draft_requested' AND occurred_at>=?",
      )
      .bind(tenantId, monthStart)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }
  async changeRequestCreateWithDraftQuota(
    value: ChangeRequestRecord,
    createdHistoryId: string,
    reservation: DraftQuotaReservation,
  ) {
    const [created] = await this.database.batch([
      this.database
        .prepare(
          `INSERT INTO change_requests (id, tenant_id, customer_system_id, assigned_user_id, title, body, received_on, status, created_at)
           SELECT ?,?,?,?,?,?,?,?,? WHERE ? IS NULL OR (SELECT count(*) FROM change_request_histories WHERE tenant_id=? AND action='draft_requested' AND occurred_at>=?) < ?`,
        )
        .bind(
          value.id,
          value.tenantId,
          value.customerSystemId,
          value.assignedUserId,
          value.title,
          value.body,
          value.receivedOn,
          value.status,
          value.createdAt,
          reservation.limit,
          reservation.tenantId,
          reservation.monthStart,
          reservation.limit,
        ),
      this.database
        .prepare(
          `INSERT INTO change_request_histories (id, tenant_id, change_request_id, user_id, action, occurred_at)
           SELECT ?,?,?,?,'created',? WHERE EXISTS (SELECT 1 FROM change_requests WHERE tenant_id=? AND id=?)`,
        )
        .bind(
          createdHistoryId,
          value.tenantId,
          value.id,
          reservation.actorId,
          reservation.occurredAt,
          value.tenantId,
          value.id,
        ),
      this.database
        .prepare(
          `INSERT INTO change_request_histories (id, tenant_id, change_request_id, user_id, action, occurred_at)
           SELECT ?,?,?,?,'draft_requested',? WHERE EXISTS (SELECT 1 FROM change_requests WHERE tenant_id=? AND id=?)`,
        )
        .bind(
          reservation.draftRequestedHistoryId,
          value.tenantId,
          value.id,
          reservation.actorId,
          reservation.occurredAt,
          value.tenantId,
          value.id,
        ),
    ]);
    return (created?.meta.changes ?? 0) > 0;
  }
  async changeRequestRestartDraftWithinQuota(
    tenantId: string,
    id: string,
    reservation: DraftQuotaReservation,
  ) {
    const [reserved] = await this.database.batch([
      this.database
        .prepare(
          `INSERT INTO change_request_histories (id, tenant_id, change_request_id, user_id, action, occurred_at)
           SELECT ?,?,?,?,'draft_requested',? WHERE EXISTS (SELECT 1 FROM change_requests WHERE tenant_id=? AND id=? AND status='draft_failed')
           AND (? IS NULL OR (SELECT count(*) FROM change_request_histories WHERE tenant_id=? AND action='draft_requested' AND occurred_at>=?) < ?)`,
        )
        .bind(
          reservation.draftRequestedHistoryId,
          tenantId,
          id,
          reservation.actorId,
          reservation.occurredAt,
          tenantId,
          id,
          reservation.limit,
          reservation.tenantId,
          reservation.monthStart,
          reservation.limit,
        ),
      this.database
        .prepare(
          `UPDATE change_requests SET status='drafting' WHERE tenant_id=? AND id=? AND status='draft_failed' AND EXISTS (SELECT 1 FROM change_request_histories WHERE tenant_id=? AND id=?)`,
        )
        .bind(tenantId, id, tenantId, reservation.draftRequestedHistoryId),
    ]);
    return (reserved?.meta.changes ?? 0) > 0;
  }
  async changeRequestReleaseDraftQuota(
    tenantId: string,
    id: string,
    draftRequestedHistoryId: string,
  ) {
    await this.database.batch([
      this.database
        .prepare(
          "DELETE FROM change_request_histories WHERE tenant_id=? AND id=? AND action='draft_requested'",
        )
        .bind(tenantId, draftRequestedHistoryId),
      this.database
        .prepare(
          "UPDATE change_requests SET status='draft_failed' WHERE tenant_id=? AND id=?",
        )
        .bind(tenantId, id),
    ]);
  }
  async changeRequestCustomerSystem(tenantId: string, id: string) {
    const row = await this.database
      .prepare(
        "SELECT customer_system_id id FROM change_requests WHERE tenant_id=? AND id=?",
      )
      .bind(tenantId, id)
      .first<{ id: string | null }>();
    return row?.id ?? null;
  }
  async changeRequestVisible(tenantId: string, actorId: string, id: string) {
    const row = await this.database
      .prepare(
        "SELECT cr.customer_system_id systemId FROM change_requests cr WHERE cr.tenant_id=? AND cr.id=?",
      )
      .bind(tenantId, id)
      .first<{ systemId: string | null }>();
    if (!row) return false;
    if (!row.systemId)
      return !!(await this.database
        .prepare(
          "SELECT 1 FROM users u WHERE u.id=? AND u.tenant_id=? AND (u.is_super_admin=0) AND (EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.fixed=1) OR NOT EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=u.id AND rp.permission_code IN ('change_request_intake','draft_review','estimate_management') AND EXISTS(SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id)))",
        )
        .bind(actorId, tenantId)
        .first());
    const customer = await this.database
      .prepare(
        "SELECT customer_id customerId FROM customer_systems WHERE tenant_id=? AND id=?",
      )
      .bind(tenantId, row.systemId)
      .first<{ customerId: string }>();
    if (!customer) return false;
    const allowed = await this.database
      .prepare(
        "SELECT 1 FROM users u WHERE u.id=? AND u.tenant_id=? AND (EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.fixed=1) OR EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=u.id AND rp.permission_code IN ('change_request_intake','draft_review','estimate_management') AND (NOT EXISTS(SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id) OR EXISTS(SELECT 1 FROM role_customers rc WHERE rc.role_id=r.id AND rc.customer_id=?))))",
      )
      .bind(actorId, tenantId, customer.customerId)
      .first();
    return !!allowed;
  }
  async changeRequestUpdateAssignee(
    tenantId: string,
    id: string,
    assignedUserId: string | null,
  ) {
    await this.database
      .prepare(
        "UPDATE change_requests SET assigned_user_id=? WHERE tenant_id=? AND id=?",
      )
      .bind(assignedUserId, tenantId, id)
      .run();
    return true;
  }
  async activeAssignees(tenantId: string) {
    return (
      await this.database
        .prepare(
          "SELECT id,name FROM users WHERE tenant_id=? AND status='active' ORDER BY name",
        )
        .bind(tenantId)
        .all<{ id: string; name: string }>()
    ).results;
  }
  async userCanBeAssignee(tenantId: string, userId: string) {
    const row = await this.database
      .prepare(
        "SELECT 1 FROM users u WHERE u.id=? AND u.tenant_id=? AND u.status='active' AND (EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.fixed=1) OR EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id JOIN role_permission_scopes rp ON rp.role_id=r.id WHERE ur.user_id=u.id AND rp.permission_code='draft_review'))",
      )
      .bind(userId, tenantId)
      .first();
    return !!row;
  }
  async changeRequestUpdateItemContent(
    tenantId: string,
    requestId: string,
    itemId: string,
    content: string,
  ) {
    await this.database
      .prepare(
        "UPDATE change_request_items SET content=?,review_status=CASE WHEN content=? THEN review_status ELSE 'modified' END WHERE tenant_id=? AND change_request_id=? AND id=?",
      )
      .bind(content, content, tenantId, requestId, itemId)
      .run();
    return this.item(tenantId, requestId, itemId);
  }
  async changeRequestUpdateItemEffort(
    tenantId: string,
    requestId: string,
    itemId: string,
    effortDays: number | null,
  ) {
    await this.database
      .prepare(
        "UPDATE change_request_items SET effort_days=?,review_status=CASE WHEN review_status='confirmed' AND effort_days IS NOT ? THEN 'modified' ELSE review_status END WHERE tenant_id=? AND change_request_id=? AND id=?",
      )
      .bind(effortDays, effortDays, tenantId, requestId, itemId)
      .run();
    return this.item(tenantId, requestId, itemId);
  }
  async changeRequestConfirmItem(
    tenantId: string,
    requestId: string,
    itemId: string,
  ) {
    await this.database
      .prepare(
        "UPDATE change_request_items SET review_status='confirmed' WHERE tenant_id=? AND change_request_id=? AND id=?",
      )
      .bind(tenantId, requestId, itemId)
      .run();
    return this.item(tenantId, requestId, itemId);
  }
  private async item(tenantId: string, requestId: string, itemId: string) {
    const row = await this.database
      .prepare(
        "SELECT i.id,i.category,i.content,CASE WHEN m.item_id IS NULL THEN 'ai' ELSE 'manual' END origin,i.review_status reviewStatus,i.effort_days effortDays FROM change_request_items i LEFT JOIN change_request_manual_items m ON m.tenant_id=i.tenant_id AND m.item_id=i.id WHERE i.tenant_id=? AND i.change_request_id=? AND i.id=?",
      )
      .bind(tenantId, requestId, itemId)
      .first<any>();
    return row ? { ...row, sections: [] } : null;
  }
  async changeRequestAllItemsConfirmed(tenantId: string, requestId: string) {
    const row = await this.database
      .prepare(
        "SELECT count(*) count, sum(review_status='confirmed') confirmed FROM change_request_items WHERE tenant_id=? AND change_request_id=?",
      )
      .bind(tenantId, requestId)
      .first<{ count: number; confirmed: number }>();
    return !!row && row.count > 0 && row.count === row.confirmed;
  }
}
