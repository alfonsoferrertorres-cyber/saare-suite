import { requireTenantContext, runWithTenantContext } from "@saare/tenant-context";

function assertD1Binding(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("D1_BINDING_MISSING: Se requiere el binding D1 válido (env.DB).");
  }
}

function assertTenantMatch(recordTenantId, activeTenantId) {
  if (!recordTenantId || recordTenantId !== activeTenantId) {
    throw new Error(
      `TENANT_ISOLATION_VIOLATION: Intento de acceso cruzado (${recordTenantId} !== ${activeTenantId}).`
    );
  }
}

function withOptionalTenant(fallbackTenantId, fn) {
  if (fallbackTenantId) {
    return runWithTenantContext({ tenantId: fallbackTenantId }, fn);
  }
  return fn();
}

export function createTenantRepository(db, fallbackTenantId = null) {
  assertD1Binding(db);

  return {
    async getLatestAuditHash() {
      return withOptionalTenant(fallbackTenantId, async () => {
        const ctx = requireTenantContext();
        const row = await db
          .prepare(
            `SELECT entry_hash
               FROM tenant_audit_ledger
              WHERE tenant_id = ?1
              ORDER BY rowid DESC
              LIMIT 1`
          )
          .bind(ctx.tenantId)
          .first();

        return row?.entry_hash || null;
      });
    },

    async appendAuditEntry(auditRecord, metadata = {}) {
      return withOptionalTenant(fallbackTenantId, async () => {
        const ctx = requireTenantContext();
        const recordTenantId = auditRecord?.tenantId ?? auditRecord?.tenant_id;
        assertTenantMatch(recordTenantId, ctx.tenantId);

        const id = auditRecord?.id || crypto.randomUUID();
        const traceId = auditRecord?.traceId ?? auditRecord?.trace_id;
        const actorId = auditRecord?.actorId ?? auditRecord?.actor_id ?? ctx.actorId ?? "system";
        const eventType = auditRecord?.eventType ?? auditRecord?.event_type;
        const verdict = auditRecord?.verdict;
        const schemaVersion = auditRecord?.schemaVersion ?? auditRecord?.schema_version ?? "SGP 1.0";
        const timestampUtc =
          auditRecord?.timestampUtc ?? auditRecord?.timestamp_utc ?? new Date().toISOString();
        const payloadHash = auditRecord?.payloadHash ?? auditRecord?.payload_hash;
        const previousHash = auditRecord?.previousHash ?? auditRecord?.previous_hash ?? null;
        const entryHash = auditRecord?.entryHash ?? auditRecord?.entry_hash;
        const metadataJson =
          auditRecord?.metadataJson ?? auditRecord?.metadata_json ?? JSON.stringify(metadata || {});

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
            traceId,
            actorId,
            eventType,
            verdict,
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
          entryHash
        };
      });
    },

    async listAuditEntriesByTrace(traceId) {
      return withOptionalTenant(fallbackTenantId, async () => {
        const ctx = requireTenantContext();
        if (!traceId || typeof traceId !== "string") {
          throw new Error("INVALID_TRACE_ID: Se requiere un traceId válido.");
        }

        const result = await db
          .prepare(
            `SELECT id, tenant_id, trace_id, actor_id, event_type, verdict,
                    schema_version, timestamp_utc, payload_hash, previous_hash,
                    entry_hash, metadata_json
               FROM tenant_audit_ledger
              WHERE tenant_id = ?1
                AND trace_id = ?2
              ORDER BY rowid ASC`
          )
          .bind(ctx.tenantId, traceId.trim())
          .all();

        return result?.results || [];
      });
    }
  };
}