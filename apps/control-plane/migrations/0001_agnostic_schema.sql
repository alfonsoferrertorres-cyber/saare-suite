-- control-plane/migrations/0001_agnostic_schema.sql
CREATE TABLE IF NOT EXISTS evidences (
  id VARCHAR(64) PRIMARY KEY,
  verdict_id VARCHAR(64) NOT NULL,
  evidence_id VARCHAR(64) NOT NULL,
  tenant_id VARCHAR(64) NOT NULL,
  decision VARCHAR(16) NOT NULL,
  payload_hash VARCHAR(64) NOT NULL,
  ed25519_signature TEXT NOT NULL,
  tsa_token TEXT,
  created_at VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_evidences_tenant ON evidences(tenant_id);
CREATE INDEX IF NOT EXISTS idx_evidences_verdict ON evidences(verdict_id);
CREATE INDEX IF NOT EXISTS idx_evidences_evidence_id ON evidences(evidence_id);

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL,
  audit_token VARCHAR(128) NOT NULL,
  provider VARCHAR(64) NOT NULL,
  digest VARCHAR(64) NOT NULL,
  ed25519_signature TEXT,
  hitl_required INTEGER NOT NULL DEFAULT 0,
  hitl_status VARCHAR(48) NOT NULL DEFAULT 'NOT_REQUIRED',
  timestamp INTEGER NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'VERIFIED'
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_ts ON audit_logs(tenant_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_digest ON audit_logs(digest);