export type AuditVerdict = 'VALIDADO' | 'RECHAZADO';

export interface AuditLedgerInput {
  id: string;
  tenant_id: string;
  trace_id: string;
  actor_id: string;
  event_type: string;
  verdict: AuditVerdict;
  schema_version: string;
  timestamp_utc: string;
  payload_hash: string;
  metadata?: Record<string, unknown>;
}

export interface AuditLedgerRecord extends Omit<AuditLedgerInput, 'metadata'> {
  previous_hash: string | null;
  entry_hash: string;
  metadata_json: string;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

/**
 * Ordena claves de forma recursiva para obtener una representación JSON canónica
 * antes de calcular hashes o serializar metadata_json.
 */
export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const v = record[key];
      if (v !== undefined) {
        sorted[key] = canonicalize(v);
      }
    }
    return sorted;
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeEntryHash(params: {
  tenant_id: string;
  trace_id: string;
  actor_id: string;
  event_type: string;
  verdict: AuditVerdict;
  schema_version: string;
  timestamp_utc: string;
  payload_hash: string;
  previous_hash: string | null;
  metadata_json: string;
}): Promise<string> {
  const canonicalPayload = stableStringify({
    tenant_id: params.tenant_id,
    trace_id: params.trace_id,
    actor_id: params.actor_id,
    event_type: params.event_type,
    verdict: params.verdict,
    schema_version: params.schema_version,
    timestamp_utc: params.timestamp_utc,
    payload_hash: params.payload_hash,
    previous_hash: params.previous_hash ?? '',
    metadata_json: params.metadata_json,
  });

  return sha256Hex(canonicalPayload);
}

async function getLatestEntryHash(
  db: D1DatabaseLike,
  tenantId: string
): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT entry_hash
       FROM tenant_audit_ledger
       WHERE tenant_id = ?1
       ORDER BY rowid DESC
       LIMIT 1`
    )
    .bind(tenantId)
    .first<{ entry_hash: string }>();

  return row?.entry_hash ?? null;
}

/**
 * Inserta una entrada encadenada en tenant_audit_ledger con reintentos ante
 * colisión de secuencia o unicidad en entry_hash.
 */
export async function appendAuditEvent(
  db: D1DatabaseLike,
  input: AuditLedgerInput,
  maxRetries = 5
): Promise<AuditLedgerRecord> {
  const metadataJson = stableStringify(input.metadata ?? {});

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const previousHash = await getLatestEntryHash(db, input.tenant_id);

    const entryHash = await computeEntryHash({
      tenant_id: input.tenant_id,
      trace_id: input.trace_id,
      actor_id: input.actor_id,
      event_type: input.event_type,
      verdict: input.verdict,
      schema_version: input.schema_version,
      timestamp_utc: input.timestamp_utc,
      payload_hash: input.payload_hash,
      previous_hash: previousHash,
      metadata_json: metadataJson,
    });

    try {
      await db
        .prepare(
          `INSERT INTO tenant_audit_ledger (
             id,
             tenant_id,
             trace_id,
             actor_id,
             event_type,
             verdict,
             schema_version,
             timestamp_utc,
             payload_hash,
             previous_hash,
             entry_hash,
             metadata_json
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`
        )
        .bind(
          input.id,
          input.tenant_id,
          input.trace_id,
          input.actor_id,
          input.event_type,
          input.verdict,
          input.schema_version,
          input.timestamp_utc,
          input.payload_hash,
          previousHash,
          entryHash,
          metadataJson
        )
        .run();

      return {
        ...input,
        previous_hash: previousHash,
        entry_hash: entryHash,
        metadata_json: metadataJson,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isUniqueOrConstraintError =
        msg.includes('UNIQUE') || msg.includes('constraint');

      if (!isUniqueOrConstraintError || attempt === maxRetries) {
        throw err;
      }
    }
  }

  throw new Error('Failed to append audit ledger entry after retries');
}