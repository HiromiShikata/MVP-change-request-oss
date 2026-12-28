import type { AuditLog, AuditLogQuery } from "../../../entity/auditLog";

export interface AuditLogRepository {
  append(log: AuditLog): Promise<void>;
  list(query: AuditLogQuery): Promise<{ items: AuditLog[]; total: number }>;
}
