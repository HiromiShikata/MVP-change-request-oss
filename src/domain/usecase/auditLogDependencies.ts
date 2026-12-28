import type { AuditLogRepository } from "./adapter-interface/repository/auditLogRepository";

export type AuditLogDependencies = {
  auditLogs: AuditLogRepository;
  now: () => Date;
};
