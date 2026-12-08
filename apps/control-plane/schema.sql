CREATE TABLE IF NOT EXISTS killswitch_state (
  tenant_id TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS traces (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_email TEXT,
  category TEXT,
  type TEXT,
  prompt TEXT,
  sanitized_payload TEXT,
  decision TEXT NOT NULL DEFAULT 'ALLOW',
  verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
  merkle_root TEXT,
  ed25519_sig TEXT,
  latency_ms REAL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traces_tenant_created ON traces (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS executive_seats (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVO',
  created_at TEXT NOT NULL,
  UNIQUE(tenant_id, email)
);

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  label TEXT NOT NULL,
  scopes TEXT,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS merkle_batches (
  batch_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  merkle_root TEXT NOT NULL,
  custody_mode TEXT NOT NULL,
  sealed_at TEXT NOT NULL
);