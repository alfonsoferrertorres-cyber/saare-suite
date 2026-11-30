// control-plane/repositories/auditRepository.js
import { BaseRepository } from "./baseRepository.js";

function normalizeTenantId(rawTenant = "") {
  const clean = String(rawTenant || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .slice(0, 32);
  if (!clean) {
    throw new Error("TENANT_REQUIRED: Se requiere un tenant_id válido para operaciones de auditoría.");
  }
  return clean;
}

export class AuditRepository extends BaseRepository {
  constructor(env) {
    super(env);
  }

  // Registra un evento de inferencia/comando sellado ex-ante aislado por tenant
  async logAuditEvent(eventData = {}) {
    const tenantId = normalizeTenantId(eventData.tenantId || eventData.tenant_id || eventData.tenant);
    const query = `
      INSERT INTO audit_logs (
        id, tenant_id, audit_token, provider, digest, hitl_required, hitl_status, timestamp, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const params = [
      eventData.id,
      tenantId,
      eventData.auditToken,
      eventData.provider,
      eventData.digest,
      eventData.hitlRequired ? 1 : 0,
      eventData.hitlStatus || (eventData.hitlRequired ? "PENDING_HUMAN_VERIFICATION" : "NOT_REQUIRED"),
      eventData.timestamp || Date.now(),
      eventData.status || "VERIFIED"
    ];

    const executor = await this.prepare(query, params);
    return await executor.run();
  }

  // Consulta el historial de evidencias aislado por tenant para la consola GRC
  async getLatestLogs(tenantId, limit = 50) {
    const cleanTenant = normalizeTenantId(tenantId);
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const query = `
      SELECT * FROM audit_logs
      WHERE tenant_id = ?
      ORDER BY timestamp DESC
      LIMIT ?
    `;
    const executor = await this.prepare(query, [cleanTenant, safeLimit]);
    return await executor.all();
  }
}