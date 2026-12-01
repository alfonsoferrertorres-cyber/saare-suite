import { requireTenantContext } from "@saare/tenant-context";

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

export function createTenantRepository(db) {
  assertD1Binding(db);

  return {
    async getLatestAuditHash() {
      const ctx = requireTenantContext();
      const row = await db
        .prepare(
          `SELECT entry_hash
             FROM tenant_audit_ledger
            WHERE tenant_id = ?1
            ORDER BY timestamp_utc DESC
            LIMIT 1`
        )
        .bind(ctx.tenantId)
        .first();

      return row?.entry_hash || null;
    },

    async appendAuditEntry(auditRecord, metadata = {}) {
      const ctx = requireTenantContext();
      assertTenantMatch(auditRecord?.tenantId, ctx.tenantId);

      const id = crypto.randomUUID();
      const metadataJson = JSON.stringify(metadata || {});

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
          auditRecord.traceId,
          auditRecord.actorId,
          auditRecord.eventType,
          auditRecord.verdict,
          auditRecord.schemaVersion,
          auditRecord.timestampUtc,
          auditRecord.payloadHash,
          auditRecord.previousHash,
          auditRecord.entryHash,
          metadataJson
        )
        .run();

      return {
        id,
        tenantId: ctx.tenantId,
        entryHash: auditRecord.entryHash
      };
    },

    async listAuditEntriesByTrace(traceId) {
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
            ORDER BY timestamp_utc ASC`
        )
        .bind(ctx.tenantId, traceId.trim())
        .all();

      return result?.results || [];
    }
  };
}