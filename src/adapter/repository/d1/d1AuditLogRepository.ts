import type {
  AuditLog,
  AuditLogQuery,
  AuditObjectType,
  AuditOperation,
  AuditOutcome,
} from "../../../domain/entity/auditLog";
import type { AuditLogRepository } from "../../../domain/usecase/adapter-interface/repository/auditLogRepository";

type AuditLogRow = {
  id: string;
  tenant_id: string | null;
  actor_user_id: string | null;
  operation: string;
  object_type: string;
  object_id: string | null;
  outcome: string;
  occurred_at: string;
};

function auditLogFromRow(row: AuditLogRow): AuditLog {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    actorUserId: row.actor_user_id,
    operation: row.operation as AuditOperation,
    objectType: row.object_type as AuditObjectType,
    objectId: row.object_id,
    outcome: row.outcome as AuditOutcome,
    occurredAt: row.occurred_at,
  };
}

export class D1AuditLogRepository implements AuditLogRepository {
  constructor(private readonly database: D1Database) {}

  async append(log: AuditLog): Promise<void> {
    await this.database
      .prepare(
        "INSERT INTO audit_logs (id, tenant_id, actor_user_id, operation, object_type, object_id, outcome, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        log.id,
        log.tenantId,
        log.actorUserId,
        log.operation,
        log.objectType,
        log.objectId,
        log.outcome,
        log.occurredAt,
      )
      .run();
  }

  async list(
    query: AuditLogQuery,
  ): Promise<{ items: AuditLog[]; total: number }> {
    const conditions = ["tenant_id = ?", "occurred_at >= ?", "occurred_at < ?"];
    const bindings: (string | number)[] = [
      query.tenantId,
      query.fromUtc,
      query.toUtc,
    ];
    if (query.userId !== null) {
      conditions.push("actor_user_id = ?");
      bindings.push(query.userId);
    }
    if (query.operation !== null) {
      conditions.push("operation = ?");
      bindings.push(query.operation);
    }
    const whereClause = conditions.join(" AND ");
    const totalRow = await this.database
      .prepare(`SELECT COUNT(*) AS total FROM audit_logs WHERE ${whereClause}`)
      .bind(...bindings)
      .first<{ total: number }>();
    const result = await this.database
      .prepare(
        `SELECT id, tenant_id, actor_user_id, operation, object_type, object_id, outcome, occurred_at
         FROM audit_logs WHERE ${whereClause}
         ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .bind(...bindings, query.limit, query.offset)
      .all<AuditLogRow>();
    return {
      items: result.results.map(auditLogFromRow),
      total: totalRow?.total ?? 0,
    };
  }
}
