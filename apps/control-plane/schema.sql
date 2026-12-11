-- ==============================================================================
-- ESQUEMA CANONICO S.A.A.R.E. MULTITENANT (CLOUDFLARE D1 / SQLITE - SGP 1.0)
-- Compatible con: evidenceVaultEngine.js, telemetryServer.js, stripeWebhook.js
-- ==============================================================================

PRAGMA foreign_keys = ON;

-- 1. Tenants (soporta tenant_id canonico y alias id para compatibilidad)
CREATE TABLE IF NOT EXISTS tenants (
  tenant_id TEXT PRIMARY KEY,
  id TEXT UNIQUE,
  name TEXT NOT NULL,
  plan_id TEXT NOT NULL DEFAULT 'starter',
  plan TEXT NOT NULL DEFAULT 'starter',
  status TEXT NOT NULL DEFAULT 'active',
  quota INTEGER NOT NULL DEFAULT 10000,
  expires_at TEXT,
  config_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tenants_status ON tenants(status);

INSERT OR IGNORE INTO tenants (tenant_id, id, name, plan_id, plan, status, quota)
VALUES
  ('ENTERPRISE', 'ENTERPRISE', 'Enterprise Tenant', 'enterprise', 'enterprise', 'active', 1000000),
  ('PRO', 'PRO', 'Pro Tenant', 'pro', 'pro', 'active', 100000),
  ('STARTER', 'STARTER', 'Starter Tenant', 'starter', 'starter', 'active', 10000);

-- 2. Usuarios (soporta email, tenant_id, password_hash, role, company, is_verified)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  name TEXT,
  company TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  status TEXT NOT NULL DEFAULT 'active',
  is_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_users_tenant_id ON users(tenant_id);

-- 3. Asientos ejecutivos
CREATE TABLE IF NOT EXISTS executive_seats (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT,
  seat_role TEXT NOT NULL DEFAULT 'executive',
  active INTEGER NOT NULL DEFAULT 1,
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_executive_seats_tenant_id ON executive_seats(tenant_id);

-- 4. API Tokens
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  scopes TEXT NOT NULL DEFAULT 'read',
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_tenant_id ON api_tokens(tenant_id);

-- 5. Killswitch por tenant
CREATE TABLE IF NOT EXISTS killswitch_state (
  tenant_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

-- 6. Reglas personalizadas por tenant
CREATE TABLE IF NOT EXISTS custom_rules (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  pattern TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'block',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_custom_rules_tenant_id ON custom_rules(tenant_id);

-- 7. Trazas consolidadas (compatible con evidenceVaultEngine.js y consultas por tenant_id)
CREATE TABLE IF NOT EXISTS consolidated_traces (
  trace_id TEXT PRIMARY KEY,
  id TEXT,
  tenant_id TEXT NOT NULL,
  run_id TEXT,
  user_email TEXT NOT NULL DEFAULT '',
  final_evaluator_node TEXT NOT NULL DEFAULT 'EDGE_WORKER_PEP_L7',
  decision TEXT NOT NULL DEFAULT 'ALLOW',
  final_decision TEXT NOT NULL DEFAULT 'ALLOW',
  final_action TEXT NOT NULL DEFAULT 'ALLOWED',
  risk_score REAL NOT NULL DEFAULT 0,
  execution_latency_ms REAL DEFAULT 0.0,
  timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  prompt TEXT NOT NULL DEFAULT '',
  sanitized_payload TEXT DEFAULT '',
  verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
  anchored INTEGER DEFAULT 0,
  ms3v_hash TEXT DEFAULT '',
  ms3v_timestamp_ns TEXT DEFAULT '',
  payload_json TEXT,
  governance_json TEXT,
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_id ON consolidated_traces(tenant_id);
CREATE INDEX IF NOT EXISTS idx_consolidated_traces_trace_id ON consolidated_traces(trace_id);
CREATE INDEX IF NOT EXISTS idx_consolidated_traces_created_at ON consolidated_traces(created_at);

-- 8. Runs / Evidencias (compatible con evidenceVaultEngine.js y telemetryServer.js)
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  evidence_id TEXT UNIQUE NOT NULL,
  trace_id TEXT NOT NULL,
  verdictId TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT 'ALLOW',
  verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
  user TEXT NOT NULL DEFAULT 'anonymous',
  tenant TEXT NOT NULL,
  tenant_id TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  prompt TEXT DEFAULT '',
  responseOutput TEXT DEFAULT '',
  metadata_json TEXT,
  governance_json TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_runs_tenant ON runs(tenant);
CREATE INDEX IF NOT EXISTS idx_runs_tenant_id ON runs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_runs_trace_id ON runs(trace_id);
CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at);

-- 9. Lotes forenses
CREATE TABLE IF NOT EXISTS forensic_batches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_hash TEXT NOT NULL,
  item_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_forensic_batches_tenant_id ON forensic_batches(tenant_id);

-- 10. Anclajes Merkle
CREATE TABLE IF NOT EXISTS merkle_anchors (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  tsa_token TEXT,
  anchored_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (tenant_id) REFERENCES tenants(tenant_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_merkle_anchors_tenant_id ON merkle_anchors(tenant_id);
CREATE INDEX IF NOT EXISTS idx_merkle_anchors_batch_id ON merkle_anchors(batch_id);

-- 11. Idempotencia de webhooks de Stripe
CREATE TABLE IF NOT EXISTS stripe_processed_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  tenant_id TEXT,
  processed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_stripe_events_tenant_id ON stripe_processed_events(tenant_id);