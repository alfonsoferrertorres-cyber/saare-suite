-- ============================================================================
-- S.A.A.R.E. / MS3V — Esquema Base para Cloudflare D1 / SQLite
-- ============================================================================

PRAGMA foreign_keys = ON;

-- 1. Registro de inquilinos (tenants) y estado operativo / de licencia
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('SANDBOX', 'STANDARD', 'ENTERPRISE')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  policy_version TEXT NOT NULL DEFAULT 'v1',
  policy_hash TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

-- 2. Política activa o histórica por inquilino (alineado con gobernanza / op.exp.2)
CREATE TABLE IF NOT EXISTS tenant_policies (
  policy_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  version TEXT NOT NULL,
  policy_hash TEXT NOT NULL,
  rules_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  created_at_utc TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, version)
);

CREATE INDEX IF NOT EXISTS idx_policies_tenant_active
  ON tenant_policies (tenant_id, is_active, created_at_utc DESC);

-- 3. Ledger de auditoría encadenado por inquilino (fuente de eventos)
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
  metadata_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_ledger_tenant_ts
  ON tenant_audit_ledger (tenant_id, timestamp_utc DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_tenant_trace
  ON tenant_audit_ledger (tenant_id, trace_id);

CREATE INDEX IF NOT EXISTS idx_ledger_tenant_verdict
  ON tenant_audit_ledger (tenant_id, verdict, timestamp_utc DESC);

-- 4. Seguimiento de escalado / revisión humana (op.mon.3) vinculado a un evento
CREATE TABLE IF NOT EXISTS audit_escalations (
  escalation_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  ledger_entry_id TEXT NOT NULL,
  trace_id TEXT NOT NULL,
  risk_code TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED')),
  reviewer_id TEXT,
  resolution_notes TEXT,
  created_at_utc TEXT NOT NULL,
  resolved_at_utc TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE RESTRICT,
  FOREIGN KEY (ledger_entry_id) REFERENCES tenant_audit_ledger(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_escalations_tenant_status
  ON audit_escalations (tenant_id, status, created_at_utc DESC);