CREATE TABLE two_factor_credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  sealed_secret TEXT NOT NULL,
  enabled_at TEXT,
  last_used_time_step INTEGER,
  failed_attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(failed_attempt_count >= 0),
  locked_until TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE two_factor_login_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE two_factor_recovery_codes (
  user_id TEXT NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE audit_log_deletion_permits (
  tenant_id TEXT PRIMARY KEY,
  granted_at TEXT NOT NULL
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT,
  actor_user_id TEXT,
  operation TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT,
  outcome TEXT NOT NULL CHECK(outcome IN ('succeeded', 'failed')),
  occurred_at TEXT NOT NULL
);

CREATE INDEX audit_logs_tenant_occurred_at_index ON audit_logs (tenant_id, occurred_at, id);

CREATE TRIGGER audit_logs_reject_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs records are append-only');
END;

CREATE TRIGGER audit_logs_reject_delete
BEFORE DELETE ON audit_logs
WHEN NOT EXISTS (
  SELECT 1 FROM audit_log_deletion_permits WHERE tenant_id IS OLD.tenant_id
)
BEGIN
  SELECT RAISE(ABORT, 'audit_logs records can be deleted only with a tenant deletion permit');
END;
