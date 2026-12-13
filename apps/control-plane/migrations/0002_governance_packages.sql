-- control-plane/migrations/0002_governance_packages.sql
CREATE TABLE IF NOT EXISTS governance_packages (
  id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL,
  evidence_id VARCHAR(64) NOT NULL,
  trace_id VARCHAR(64),
  conversation_id VARCHAR(128),
  assignee_email VARCHAR(160),
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_SIGN_OFF',
  pre_sign_hash VARCHAR(64) NOT NULL,
  payload_json TEXT NOT NULL,
  technician_email VARCHAR(160),
  technician_signature TEXT,
  signed_at VARCHAR(40),
  final_hash VARCHAR(64),
  exported_at VARCHAR(40),
  created_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_gov_packages_tenant_status ON governance_packages(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_gov_packages_evidence ON governance_packages(evidence_id);
CREATE INDEX IF NOT EXISTS idx_gov_packages_assignee ON governance_packages(assignee_email, status);
