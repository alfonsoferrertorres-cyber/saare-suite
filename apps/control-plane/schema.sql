-- ==============================================================================
-- ESQUEMA CANONICO S.A.A.R.E. MULTITENANT (CLOUDFLARE D1 / SQLITE - SGP 1.0)
-- ==============================================================================

PRAGMA foreign_keys = ON;

-- 1. Tenants
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  id TEXT UNIQUE,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'enterprise',
  plan_id TEXT NOT NULL DEFAULT 'ENTERPRISE_1990',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  quota INTEGER NOT NULL DEFAULT 1000000,
  expires_at TEXT,
  owner_email TEXT,
  config_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tenants_status_plan ON tenants(status, plan_id);

INSERT OR IGNORE INTO tenants (tenant_id, id, name, plan, plan_id, status, quota)
VALUES
  ('ENTERPRISE', 'ENTERPRISE', 'S.A.A.R.E. Enterprise Master Tenant', 'enterprise', 'ENTERPRISE_1990', 'ACTIVE', 1000000000),
  ('DEFAULT', 'DEFAULT', 'S.A.A.R.E. Default Tenant', 'enterprise', 'ENTERPRISE_1990', 'ACTIVE', 1000000);

-- 2. Usuarios
CREATE TABLE IF NOT EXISTS users (
  email TEXT PRIMARY KEY,
  tenant_id TEXT,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'CISO_ADMIN',
  is_verified INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_users_company ON users(company);
CREATE INDEX IF NOT EXISTS idx_users_tenant_email ON users(tenant_id, email);

-- 3. Reglas personalizadas por tenant
CREATE TABLE IF NOT EXISTS custom_rules (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pattern TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'BLOCK',
  priority INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_custom_rules_tenant_enabled ON custom_rules(tenant_id, enabled, priority);

-- 4. Ajustes de reglas y comandos de protocolo por tenant
CREATE TABLE IF NOT EXISTS tenant_rule_settings (
  tenant_id TEXT PRIMARY KEY,
  rules_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tenant_protocol_settings (
  tenant_id TEXT PRIMARY KEY,
  commands_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

-- 5. Consumo mensual por tenant
CREATE TABLE IF NOT EXISTS tenant_usage (
  tenant_id TEXT NOT NULL,
  billing_period TEXT NOT NULL,
  verdict_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, billing_period),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

-- 6. Solicitudes de evaluación
CREATE TABLE IF NOT EXISTS evaluation_requests (
  request_id TEXT PRIMARY KEY,
  id TEXT,
  tenant_id TEXT NOT NULL DEFAULT 'DEFAULT',
  trace_id TEXT,
  work_email TEXT NOT NULL DEFAULT '',
  company TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT '',
  ai_systems TEXT NOT NULL DEFAULT '',
  interest TEXT NOT NULL DEFAULT '',
  requirement TEXT NOT NULL DEFAULT '',
  payload_json TEXT,
  source_ip TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'RECEIVED',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_evaluation_requests_tenant_created ON evaluation_requests(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_evaluation_requests_trace_id ON evaluation_requests(trace_id);

-- 7. Trazas consolidadas
CREATE TABLE IF NOT EXISTS consolidated_traces (
  trace_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_email TEXT NOT NULL DEFAULT '',
  final_evaluator_node TEXT NOT NULL DEFAULT 'MS3V_BLOCK_LOGIC_PEP_L7',
  decision TEXT NOT NULL DEFAULT 'ALLOW',
  final_decision TEXT NOT NULL DEFAULT 'ALLOW',
  final_action TEXT NOT NULL DEFAULT 'ALLOWED',
  risk_score REAL NOT NULL DEFAULT 0,
  execution_latency_ms REAL NOT NULL DEFAULT 0,
  prompt TEXT NOT NULL DEFAULT '',
  sanitized_payload TEXT NOT NULL DEFAULT '',
  ms3v_hash TEXT NOT NULL DEFAULT '',
  ms3v_timestamp_ns TEXT NOT NULL DEFAULT '',
  anchored INTEGER NOT NULL DEFAULT 0,
  hitl_required INTEGER NOT NULL DEFAULT 0,
  hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  hitl_verified_by TEXT,
  hitl_verified_at TEXT,
  governance_json TEXT,
  metadata_json TEXT,
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_created ON consolidated_traces(tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_anchored ON consolidated_traces(tenant_id, anchored, timestamp);
CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_hitl ON consolidated_traces(tenant_id, hitl_status, created_at);

-- 8. Runs / Evidencias
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  evidence_id TEXT UNIQUE NOT NULL,
  trace_id TEXT NOT NULL,
  verdictId TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT 'ALLOW',
  verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
  user TEXT NOT NULL DEFAULT 'anonymous',
  tenant TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL DEFAULT '',
  responseOutput TEXT NOT NULL DEFAULT '',
  hitl_required INTEGER NOT NULL DEFAULT 0,
  hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  hitl_verified_by TEXT,
  hitl_verified_at TEXT,
  governance_json TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_runs_tenant_created ON runs(tenant, created_at);
CREATE INDEX IF NOT EXISTS idx_runs_tenant_hitl ON runs(tenant, hitl_status, created_at);

-- 9. Paquetes de gobernanza y firma HITL
CREATE TABLE IF NOT EXISTS governance_packages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  evidence_id TEXT,
  trace_id TEXT,
  conversation_id TEXT,
  assignee_email TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING_SIGN_OFF',
  pre_sign_hash TEXT,
  payload_json TEXT,
  technician_email TEXT,
  technician_signature TEXT,
  signed_at TEXT,
  final_hash TEXT,
  exported_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_governance_packages_tenant_status ON governance_packages(tenant_id, status, created_at);

-- 10. Anclajes Merkle y lotes forenses
CREATE TABLE IF NOT EXISTS merkle_anchors (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  batch_size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_merkle_anchors_tenant_created ON merkle_anchors(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS forensic_batches (
  batch_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  leaf_count INTEGER NOT NULL DEFAULT 0,
  is_qualified_eidas INTEGER NOT NULL DEFAULT 0,
  assurance_level TEXT NOT NULL DEFAULT 'LOCAL_INTEGRITY',
  tsa_reference TEXT NOT NULL DEFAULT '',
  tsa_status TEXT NOT NULL DEFAULT 'LOCAL_INTEGRITY',
  tsr_base64 TEXT NOT NULL DEFAULT '',
  batch_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_forensic_batches_tenant_created ON forensic_batches(tenant_id, created_at);

-- 11. Declaración de aplicabilidad ISO/IEC 42001, auditoría CPaaS, sellos Zero-Disk y Stripe
CREATE TABLE IF NOT EXISTS tenant_soa_iso42001 (
  tenant_id TEXT PRIMARY KEY,
  role_type TEXT NOT NULL,
  ai_act_scope TEXT NOT NULL,
  organization_name TEXT NOT NULL,
  approver_email TEXT NOT NULL DEFAULT '',
  controls_json TEXT NOT NULL,
  compiled_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cpaas_audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL,
  evidence_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_cpaas_audit_tenant_created ON cpaas_audit_logs(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS saare_audit_seals (
  seal_id TEXT PRIMARY KEY,
  receipt_hash TEXT NOT NULL,
  session_ephemeral_id TEXT NOT NULL,
  sanitized_payload_hash TEXT NOT NULL,
  entities_shielded_count INTEGER NOT NULL,
  exfiltration_blocks INTEGER NOT NULL,
  timestamp_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stripe_processed_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  tenant_id TEXT,
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_stripe_events_tenant_id ON stripe_processed_events(tenant_id);