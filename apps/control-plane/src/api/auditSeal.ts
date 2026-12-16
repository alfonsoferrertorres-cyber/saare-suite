/**
 * auditSeal.ts
 * Endpoint POST /v1/audit/seal — Registro de Evidencia Criptográfica Zero-Disk
 * Protocolo S.A.A.R.E. / MS3V (ISO/IEC 42001 & EU AI Act)
 */

export interface AuditSealEnv {
  DB?: unknown;
  SAARE_VAULT_KV?: unknown;
  tenantId?: string | null;
}

interface AuditSealPayload {
  tenant_id?: string;
  tenantId?: string;
  session_ephemeral_id: string;
  sanitized_payload_hash: string;
  entities_shielded_count: number;
  exfiltration_blocks: number;
  timestamp_utc: string;
}

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;
const SESSION_ID_REGEX = /^ses_[a-zA-Z0-9_-]{4,64}$/;
const TENANT_ID_REGEX = /^[A-Z0-9_-]{2,32}$/;

function normalizeTenant(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
  return TENANT_ID_REGEX.test(cleaned) ? cleaned : '';
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function handleAuditSealRequest(
  request: Request,
  env: AuditSealEnv
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  let body: Partial<AuditSealPayload>;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const headerTenant = normalizeTenant(request.headers.get('x-saare-tenant'));
  const bodyTenant = normalizeTenant(body.tenant_id || body.tenantId || '');
  const envTenant = normalizeTenant(env?.tenantId || '');

  if (headerTenant && bodyTenant && headerTenant !== bodyTenant) {
    return new Response(JSON.stringify({ error: 'TENANT_MISMATCH' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const resolvedTenant = bodyTenant || headerTenant || envTenant;
  if (!resolvedTenant) {
    return new Response(JSON.stringify({ error: 'TENANT_REQUIRED' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  if (
    typeof body.session_ephemeral_id !== 'string' ||
    !SESSION_ID_REGEX.test(body.session_ephemeral_id) ||
    typeof body.sanitized_payload_hash !== 'string' ||
    !SHA256_HEX_REGEX.test(body.sanitized_payload_hash)
  ) {
    return new Response(
      JSON.stringify({
        error: 'Zero-Disk Policy Violation: invalid session_ephemeral_id or sanitized_payload_hash'
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const entitiesCount = Number.isFinite(Number(body.entities_shielded_count))
    ? Math.max(0, Math.floor(Number(body.entities_shielded_count)))
    : 0;

  const exfilBlocks = Number.isFinite(Number(body.exfiltration_blocks))
    ? Math.max(0, Math.floor(Number(body.exfiltration_blocks)))
    : 0;

  const timestampUtc =
    typeof body.timestamp_utc === 'string' && !Number.isNaN(Date.parse(body.timestamp_utc))
      ? new Date(body.timestamp_utc).toISOString()
      : new Date().toISOString();

  const sealId = `seal_${crypto.randomUUID()}`;
  const canonicalRecord = JSON.stringify({
    seal_id: sealId,
    tenant_id: resolvedTenant,
    session_ephemeral_id: body.session_ephemeral_id,
    sanitized_payload_hash: body.sanitized_payload_hash.toLowerCase(),
    entities_shielded_count: entitiesCount,
    exfiltration_blocks: exfilBlocks,
    timestamp_utc: timestampUtc
  });

  const receiptHash = await sha256Hex(canonicalRecord);
  let persisted = false;

  const kv = env?.SAARE_VAULT_KV as { put?: (k: string, v: string) => Promise<void> } | undefined;
  if (kv && typeof kv.put === 'function') {
    await kv.put(`audit_seal:${resolvedTenant}:${sealId}`, canonicalRecord);
    persisted = true;
  }

  const db = env?.DB as
    | {
        prepare: (sql: string) => {
          bind: (...args: unknown[]) => { run: () => Promise<unknown> };
        };
      }
    | undefined;

  if (db && typeof db.prepare === 'function') {
    await db
      .prepare(
        `INSERT INTO saare_audit_seals (
          seal_id,
          receipt_hash,
          session_ephemeral_id,
          sanitized_payload_hash,
          entities_shielded_count,
          exfiltration_blocks,
          timestamp_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        sealId,
        receiptHash,
        body.session_ephemeral_id,
        body.sanitized_payload_hash.toLowerCase(),
        entitiesCount,
        exfilBlocks,
        timestampUtc
      )
      .run();
    persisted = true;
  }

  if (!persisted) {
    return new Response(
      JSON.stringify({ error: 'AUDIT_VAULT_UNAVAILABLE' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return new Response(
    JSON.stringify({
      status: 'SEALED_ZERO_DISK',
      tenant_id: resolvedTenant,
      seal_id: sealId,
      receipt_hash: receiptHash,
      timestamp_utc: timestampUtc
    }),
    {
      status: 201,
      headers: { 'Content-Type': 'application/json' }
    }
  );
}