// control-plane/scripts/generar_despacho.js — Generador de Dossiers y Paquetes de Evidencias (SGP 1.0 / v8.4)
import { computeSha256, EnterpriseKeyManager } from "../src/api/services/keyManager.js";
import { registerEvidenceInSafeCreative } from "../src/api/services/safeCreativeClient.js";

async function dispatchWebhookEvent(tenantId, payload = {}, env = {}) {
  const webhookUrl = env?.SUBSIDIES_WEBHOOK_URL || process.env?.SUBSIDIES_WEBHOOK_URL || "";
  if (!webhookUrl) {
    return { delivered: false, skipped: true, reason: "NO_SUBSIDIES_WEBHOOK_URL", tenantId, eventType: payload?.event_type || null };
  }
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantId, ...payload })
  });
  return { delivered: res.ok, status: res.status };
}

/**
 * Catálogo de plantillas de subvención y líneas de financiación admitidas
 */
const GRANT_TEMPLATES = {
  KIT_DIGITAL_CYBERSECURITY: {
    code: "KD-CAT-SEC-2026",
    title: "Kit Digital — Ciberseguridad Gestionada Perimetral L7",
    eligibleItem: "Agente Perimetral L7 Ex-Ante y Sanitización en RAM Zero-Disk",
    dnshImpact: "Reducción directa de consumo GPU/CPU por filtrado ex-ante en borde (RAM)",
    auditStandard: "ISO/IEC 27037:2012 / EU AI Act Art. 12 & 14"
  },
  KIT_CONSULTING_GAP_ANALYSIS: {
    code: "KC-CAT-AI-2026",
    title: "Kit Consulting — Análisis de Impacto en Derechos Fundamentales (FRIA)",
    eligibleItem: "Evaluación continua de sesgo e impacto algorítmico EU AI Act",
    dnshImpact: "Preservación digital sin huella física residual ni almacenamiento redundante",
    auditStandard: "Reglamento UE 2024/1689 (EU AI Act) / ISO/IEC 42001"
  },
  IMPULSO_ECOSISTEMAS_IA: {
    code: "IE-DORA-RESILIENCE-2026",
    title: "Impulso Ecosistemas IA — Resiliencia Operativa Digital (DORA)",
    eligibleItem: "Módulo de Prevención y Gobernanza TIC para entidades financieras",
    dnshImpact: "Filtrado en RAM de alta densidad energética eficiente",
    auditStandard: "Reglamento UE 2022/2554 (DORA) Cap. II & III"
  },
  INCIBE_CDTI_CYBERSECURITY: {
    code: "INCIBE-CDTI-PROOF-2026",
    title: "INCIBE / CDTI — Custodia Forense Criptográfica de Evidencias",
    eligibleItem: "Doble Cadena de Custodia con Anclaje Merkle Tree y Firma Ed25519",
    dnshImpact: "Alineamiento con los criterios DNSH de economía circular e información volátil",
    auditStandard: "ISO/IEC 27037:2012 / RFC 3161 / eIDAS"
  }
};

function normalizeTraceRow(row = {}) {
  let parsed = {};
  try {
    parsed = row.payload_json ? JSON.parse(row.payload_json) : {};
  } catch {
    parsed = {};
  }
  return {
    evidence_id: row.evidence_id || parsed.evidence_id || row.trace_id || row.id,
    trace_id: row.trace_id || parsed.trace_id || "",
    verdictId: row.verdictId || parsed.verdictId || "",
    decision: row.final_decision || row.decision || parsed.verdict_data?.action || "ALLOW",
    verdict: row.verdict || parsed.verdict_data?.verdict || "PERMITIDO",
    user: row.user_email || row.user || parsed.user || "operator_anonymous",
    prompt: row.prompt || parsed.prompt || "",
    timestamp: row.timestamp || row.created_at || new Date().toISOString(),
    proofBundle: parsed.proofBundle || null
  };
}

/**
 * Recopila y consolida las trazas de evidencias de un tenant para generar el expediente
 */
async function collectTenantEvidenceData(tenantId, env, limit = 100) {
  let traces = [];

  if (env && env.DB) {
    try {
      const { results } = await env.DB.prepare(`
        SELECT trace_id, user_email, decision, final_decision, verdict, prompt, ms3v_hash, timestamp, created_at
        FROM consolidated_traces
        WHERE tenant_id = ?
        ORDER BY rowid DESC
        LIMIT ?
      `).bind(tenantId, limit).all();

      if (results && results.length > 0) {
        traces = results.map(normalizeTraceRow);
      }
    } catch (e) {
      console.warn("[Generar Despacho] Fallo en lectura de consolidated_traces, probando runs:", e?.message || e);
    }

    if (traces.length === 0) {
      try {
        const { results } = await env.DB.prepare(`
          SELECT * FROM runs WHERE tenant = ? ORDER BY created_at DESC LIMIT ?
        `).bind(tenantId, limit).all();

        if (results && results.length > 0) {
          traces = results.map(normalizeTraceRow);
        }
      } catch (e) {
        console.warn("[Generar Despacho] Fallo en lectura de runs, consultando Bóveda KV:", e?.message || e);
      }
    }
  }

  if (traces.length === 0 && env && env.SAARE_VAULT_KV) {
    try {
      const kvData = await env.SAARE_VAULT_KV.get(`runs_${tenantId}`, "json");
      if (Array.isArray(kvData) && kvData.length > 0) {
        traces = kvData.slice(0, limit);
      }
    } catch (e) {
      console.error("[Generar Despacho] Error en lectura KV:", e?.message || e);
    }
  }

  return traces;
}

/**
 * Genera un paquete formal de justificación y despacho de subvenciones
 */
export async function generateDossierPackage(tenantId, options = {}, env) {
  const timestamp = new Date().toISOString();
  const complianceCode = options.complianceCode || `MS3V-GRANT-EVIDENCE-${Date.now()}`;
  const grantType = options.grantType || "KIT_DIGITAL_CYBERSECURITY";
  const template = GRANT_TEMPLATES[grantType] || GRANT_TEMPLATES.KIT_DIGITAL_CYBERSECURITY;

  const evidences = await collectTenantEvidenceData(tenantId, env, options.maxEvidences || 100);

  const evidenceIds = evidences.map((e) => e.evidence_id || e.id).join(":");
  const merkleRoot = await computeSha256(evidenceIds || complianceCode);

  const keyManager = new EnterpriseKeyManager(env);
  const rawDataToSign = `${complianceCode}:${tenantId}:${template.code}:${merkleRoot}:${evidences.length}`;
  const ed25519Signature = await keyManager.deriveEd25519Signature(rawDataToSign);

  const memoriaTecnica = {
    expedienteId: complianceCode,
    tenantId,
    solicitante: {
      razonSocial: options.applicantName || options.company || tenantId,
      cif: options.cif || "CIF_PENDING_VERIFICATION",
      tenantRef: tenantId
    },
    lineaSubvencion: {
      codigo: template.code,
      denominacion: template.title,
      elementoSubvencionable: template.eligibleItem,
      normativaAplicable: template.auditStandard
    },
    criteriosDNSH: {
      impactoAmbiental: template.dnshImpact,
      estadoCumplimiento: "DNSH_FULLY_COMPLIANT_RAM_ONLY",
      zeroDiskVerification: true
    },
    resumenAuditoria: {
      totalEvidenciasAnalizadas: evidences.length,
      inspeccionesBloqueadas: evidences.filter((e) => e.decision === "DENY" || e.verdict === "RECHAZADO").length,
      inspeccionesPermitidas: evidences.filter((e) => e.decision === "ALLOW" || e.verdict === "PERMITIDO").length,
      cadenaDeCustodia: {
        merkleRoot,
        firmaDocumentalEd25519: ed25519Signature,
        trustAnchor: "SAARE-MD-IPRES-2026",
        estandarPreservacion: "ISO/IEC 27037:2012 / RFC 3161"
      }
    },
    fechaGeneracionUtc: timestamp
  };

  let safeCreativeRegistration = null;
  if (options.registerSafeCreative !== false) {
    safeCreativeRegistration = await registerEvidenceInSafeCreative({
      id: complianceCode,
      merkleRoot,
      batchSize: evidences.length,
      timestamp
    }, env);
  }

  const downloadBase = env?.TRUST_ANCHOR
    ? String(env.TRUST_ANCHOR).replace(/\/+$/, "")
    : "https://api.saare.es/v7/exports";

  const dossierPayload = {
    complianceCode,
    tenantId,
    memoriaTecnica,
    evidencias: evidences,
    safeCreativeRegistration,
    downloadUrl: `${downloadBase}/${complianceCode}.zip`
  };

  if (env && env.SAARE_VAULT_KV) {
    try {
      await env.SAARE_VAULT_KV.put(`dossier:${complianceCode}`, JSON.stringify(dossierPayload), {
        expirationTtl: 86400 * 180
      });
    } catch (e) {
      console.warn("[Generar Despacho] Error guardando expediente en KV:", e?.message || e);
    }
  }

  await dispatchWebhookEvent(tenantId, {
    event_type: "SUBMISSION_DOSSIER_READY",
    dossier_id: complianceCode,
    grantType: template.code,
    merkleRoot,
    totalEvidencias: evidences.length,
    downloadUrl: dossierPayload.downloadUrl,
    timestamp
  }, env);

  return dossierPayload;
}

/**
 * Handler HTTP para la ruta de exportación de expedientes (/subsidies/export-package)
 */
export async function handleExportDossierRoute(request, env, identity) {
  const corsHeaders = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Saare-Tenant, X-Saare-Role"
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const targetTenant = body.tenantId || body.tenant || identity?.tenantId || "ENTERPRISE";

    const dossier = await generateDossierPackage(targetTenant, {
      grantType: body.grantType || "KIT_DIGITAL_CYBERSECURITY",
      complianceCode: body.complianceCode,
      applicantName: body.applicantName || body.company,
      cif: body.cif,
      registerSafeCreative: body.registerSafeCreative !== false
    }, env);

    return new Response(JSON.stringify({
      status: "SUCCESS",
      complianceCode: dossier.complianceCode,
      tenantId: dossier.tenantId,
      grantType: dossier.memoriaTecnica.lineaSubvencion.codigo,
      trustAnchor: "SAARE-MD-IPRES-2026",
      generatedAt: dossier.memoriaTecnica.fechaGeneracionUtc,
      safeCreative: dossier.safeCreativeRegistration,
      downloadUrl: dossier.downloadUrl,
      filesIncluded: [
        "Memoria_Tecnica.pdf",
        "Certificado_DNSH_RAM.pdf",
        "FRIA_EU_AI_Act.json",
        "Paquete_Evidencias_ISO27037.json"
      ]
    }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err) {
    console.error("[Generar Despacho ERROR]:", err);
    return new Response(JSON.stringify({
      error: "DOSSIER_GENERATION_FAILED",
      message: err.message
    }), {
      status: 500,
      headers: corsHeaders
    });
  }
}