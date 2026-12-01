CREATE TABLE IF NOT EXISTS tenant_audit_ledger (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  trace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('VALIDADO', 'RECHAZADO')),
  schema_version TEXT NOT NULL,
  timestamp_utc TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  previous_hash TEXT,
  entry_hash TEXT NOT NULL UNIQUE,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_ledger_tenant_ts
  ON tenant_audit_ledger (tenant_id, timestamp_utc DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_tenant_trace
  ON tenant_audit_ledger (tenant_id, trace_id);