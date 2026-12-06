// control-plane/repositories/auditRepository.js
import { BaseRepository } from "./baseRepository.js";

function normalizeTenantId(rawTenant = "") {
  const clean = String(rawTenant || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);

  if (!clean || clean.length < 2) {
    throw new Error("TENANT_REQUIRED: Se requiere un tenant_id válido para operaciones de auditoría.");
  }
  return clean;
}

export class AuditRepository extends BaseRepository {
  constructor(env) {
    super(env);
  }

  // Registra un evento sellado ex-ante en audit_logs y su evidencia criptográfica en evidences
  async logAuditEvent(eventData = {}) {
    const tenantId = normalizeTenantId(
      eventData.tenantId || eventData.tenant_id || eventData.tenant
    );
    const id = String(eventData.id || `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`);
    const timestamp = Number(eventData.timestamp) || Date.now();
    const createdAtIso = new Date(timestamp).toISOString();
    const digest = String(eventData.digest || eventData.payloadHash || "").trim();
    const signature = String(eventData.ed25519Signature || eventData.signature || "").trim();
    const decision = String(eventData.decision || (eventData.status === "DENIED" ? "DENY" : "ALLOW")).toUpperCase();

    const auditQuery = `
      INSERT INTO audit_logs (
        id, tenant_id, audit_token, provider, digest, ed25519_signature, hitl_required, hitl_status, timestamp, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const auditParams = [
      id,
      tenantId,
      String(eventData.auditToken || eventData.evidenceId || id),
      String(eventData.provider || "SAARE_L7_GATEWAY"),
      digest,
      signature || null,
      eventData.hitlRequired ? 1 : 0,
      eventData.hitlStatus || (eventData.hitlRequired ? "PENDING_HUMAN_VERIFICATION" : "NOT_REQUIRED"),
      timestamp,
      String(eventData.status || "VERIFIED")
    ];

    const auditExec = await this.prepare(auditQuery, auditParams);
    const auditResult = await auditExec.run();

    if (digest && signature) {
      const evidenceQuery = `
        INSERT OR IGNORE INTO evidences (
          id, verdict_id, evidence_id, tenant_id, decision, payload_hash, ed25519_signature, tsa_token, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `;
      const evidenceParams = [
        id,
        String(eventData.verdictId || id),
        String(eventData.evidenceId || eventData.auditToken || id),
        tenantId,
        decision,
        digest,
        signature,
        eventData.tsaToken || null,
        createdAtIso
      ];
      const evidenceExec = await this.prepare(evidenceQuery, evidenceParams);
      await evidenceExec.run();
    }

    return auditResult;
  }

  // Consulta el historial de evidencias aislado por tenant para la consola GRC
  async getLatestLogs(tenantId, limit = 50) {
    const cleanTenant = normalizeTenantId(tenantId);
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const query = `
      SELECT
        a.*,
        e.evidence_id,
        e.verdict_id,
        e.decision,
        e.tsa_token
      FROM audit_logs a
      LEFT JOIN evidences e
        ON e.id = a.id AND e.tenant_id = a.tenant_id
      WHERE a.tenant_id = ?
      ORDER BY a.timestamp DESC
      LIMIT ?
    `;
    const executor = await this.prepare(query, [cleanTenant, safeLimit]);
    return await executor.all();
  }
}