import { requireTenantContext, runWithTenantContext } from "@saare/tenant-context";

function canonicalizeValue(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) {
        sorted[key] = canonicalizeValue(v);
      }
    }
    return sorted;
  }
  return value;
}

export function stableStringify(value) {
  return JSON.stringify(canonicalizeValue(value));
}

export async function sha256Hex(input) {
  const text = typeof input === "string" ? input : stableStringify(input);
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function computeEntryHash({
  tenantId,
  traceId,
  actorId,
  eventType,
  verdict,
  schemaVersion,
  timestampUtc,
  payloadHash,
  previousHash,
  metadataJson
}) {
  const canonicalCore = stableStringify({
    tenant_id: tenantId,
    trace_id: traceId,
    actor_id: actorId,
    event_type: eventType,
    verdict,
    schema_version: schemaVersion,
    timestamp_utc: timestampUtc,
    payload_hash: payloadHash,
    previous_hash: previousHash ?? "",
    metadata_json: metadataJson ?? "{}"
  });
  return sha256Hex(canonicalCore);
}

export async function buildAuditRecord({
  id = crypto.randomUUID(),
  eventType,
  verdict = "VALIDADO",
  schemaVersion = "SGP 1.0",
  payload = {},
  metadata = {},
  previousHash = null,
  timestampUtc = new Date().toISOString(),
  tenantId: explicitTenantId = null
}) {
  const runBuild = async () => {
    const ctx = requireTenantContext();
    if (!eventType || typeof eventType !== "string") {
      throw new Error("INVALID_EVENT_TYPE: Se requiere 'eventType' para registrar en el ledger.");
    }

    const normalizedEventType = eventType.trim().toUpperCase();
    const normalizedVerdict = String(verdict).trim().toUpperCase();
    const actorId = ctx.actorId || "system";
    const payloadHash = await sha256Hex(payload);
    const metadataJson = stableStringify(metadata || {});
    const prevHash = previousHash || null;

    const entryHash = await computeEntryHash({
      tenantId: ctx.tenantId,
      traceId: ctx.traceId,
      actorId,
      eventType: normalizedEventType,
      verdict: normalizedVerdict,
      schemaVersion,
      timestampUtc,
      payloadHash,
      previousHash: prevHash,
      metadataJson
    });

    return {
      id,
      tenantId: ctx.tenantId,
      traceId: ctx.traceId,
      actorId,
      eventType: normalizedEventType,
      verdict: normalizedVerdict,
      schemaVersion,
      timestampUtc,
      payloadHash,
      previousHash: prevHash,
      entryHash,
      metadataJson,
      appendOnly: true
    };
  };

  if (explicitTenantId) {
    return runWithTenantContext({ tenantId: explicitTenantId }, runBuild);
  }
  return runBuild();
}

export async function appendAuditEvent(
  db,
  {
    id = crypto.randomUUID(),
    eventType,
    verdict = "VALIDADO",
    schemaVersion = "SGP 1.0",
    payload = {},
    metadata = {},
    timestampUtc = new Date().toISOString(),
    maxRetries = 5
  }
) {
  const ctx = requireTenantContext();
  const metadataJson = stableStringify(metadata || {});
  const payloadHash = await sha256Hex(payload);
  const normalizedEventType = String(eventType || "").trim().toUpperCase();
  const normalizedVerdict = String(verdict || "").trim().toUpperCase();
  const actorId = ctx.actorId || "system";

  if (!normalizedEventType) {
    throw new Error("INVALID_EVENT_TYPE: Se requiere 'eventType' para registrar en el ledger.");
  }

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const latestRow = await db
      .prepare(
        `SELECT entry_hash
           FROM tenant_audit_ledger
          WHERE tenant_id = ?1
          ORDER BY rowid DESC
          LIMIT 1`
      )
      .bind(ctx.tenantId)
      .first();

    const previousHash = latestRow?.entry_hash || null;
    const entryHash = await computeEntryHash({
      tenantId: ctx.tenantId,
      traceId: ctx.traceId,
      actorId,
      eventType: normalizedEventType,
      verdict: normalizedVerdict,
      schemaVersion,
      timestampUtc,
      payloadHash,
      previousHash,
      metadataJson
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
          id,
          ctx.tenantId,
          ctx.traceId,
          actorId,
          normalizedEventType,
          normalizedVerdict,
          schemaVersion,
          timestampUtc,
          payloadHash,
          previousHash,
          entryHash,
          metadataJson
        )
        .run();

      return {
        id,
        tenantId: ctx.tenantId,
        traceId: ctx.traceId,
        actorId,
        eventType: normalizedEventType,
        verdict: normalizedVerdict,
        schemaVersion,
        timestampUtc,
        payloadHash,
        previousHash,
        entryHash,
        metadataJson
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isConflict = msg.includes("UNIQUE") || msg.includes("constraint");
      if (!isConflict || attempt === maxRetries) {
        throw err;
      }
    }
  }

  throw new Error("Failed to append audit ledger entry after retries");
}

export async function verifyTenantChain(rows = []) {
  let expectedPreviousHash = null;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const prevHash = row.previous_hash ?? row.previousHash ?? null;
    const entryHash = row.entry_hash ?? row.entryHash;
    const metadataJson = row.metadata_json ?? row.metadataJson ?? "{}";

    if (prevHash !== expectedPreviousHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtId: row.id,
        reason: "previous_hash mismatch with preceding entry_hash"
      };
    }

    const recomputed = await computeEntryHash({
      tenantId: row.tenant_id ?? row.tenantId,
      traceId: row.trace_id ?? row.traceId,
      actorId: row.actor_id ?? row.actorId,
      eventType: row.event_type ?? row.eventType,
      verdict: row.verdict,
      schemaVersion: row.schema_version ?? row.schemaVersion,
      timestampUtc: row.timestamp_utc ?? row.timestampUtc,
      payloadHash: row.payload_hash ?? row.payloadHash,
      previousHash: prevHash,
      metadataJson
    });

    if (recomputed !== entryHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtId: row.id,
        reason: "entry_hash mismatch with canonical row content"
      };
    }

    expectedPreviousHash = entryHash;
  }

  return {
    valid: true,
    checkedCount: rows.length
  };
}