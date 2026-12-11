// control-plane/src/api/services/proofBundle.js â€” MÃ³dulo Generador de Evidencias CriptogrÃ¡ficas SGP 1.0
import { EnterpriseKeyManager, computeSha256 } from "./keyManager.js";
import { TimestampingEngine } from "./timestampingEngine.js";

export const LEGAL_RESPONSIBILITY_CHAIN = [
  "ABOGADO_PROFESIONAL",
  "DESPACHO_EMPRESA",
  "PROVEEDOR_DESARROLLADOR",
  "CLIENTE_USUARIO"
];

export const LEGAL_PRECEDENTS_REFERENCE = [
  "MATA_V_AVIANCA_2023",
  "PARK_V_KIM_2024",
  "MOFFATT_V_AIR_CANADA_2024"
];

function normalizeTenantCode(rawTenant) {
  if (!rawTenant || typeof rawTenant !== "string") return "";
  const cleaned = rawTenant
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
  return /^[A-Z0-9_-]{2,32}$/.test(cleaned) ? cleaned : "";
}

function resolveStrictTenant(rawEvidence = {}) {
  const cleanPrimary = normalizeTenantCode(rawEvidence.tenant_id || "");
  const cleanSecondary = normalizeTenantCode(rawEvidence.tenant || "");

  if (cleanPrimary && cleanSecondary && cleanPrimary !== cleanSecondary) {
    const err = new Error(
      `TENANT_MISMATCH: Conflicto de tenant en evidencia (${cleanPrimary} vs ${cleanSecondary}).`
    );
    err.code = "TENANT_MISMATCH";
    throw err;
  }

  const resolved = cleanPrimary || cleanSecondary;
  if (!resolved) {
    const err = new Error(
      "TENANT_REQUIRED: Se requiere un tenant vÃ¡lido para generar el proof bundle."
    );
    err.code = "TENANT_REQUIRED";
    throw err;
  }

  return resolved;
}

export function buildLegalGovernanceMetadata(rawEvidence = {}, tenantId) {
  const cleanTenant = normalizeTenantCode(tenantId || "");
  if (!cleanTenant) {
    const err = new Error(
      "TENANT_REQUIRED: Se requiere un tenantId vÃ¡lido para metadatos de gobernanza."
    );
    err.code = "TENANT_REQUIRED";
    throw err;
  }

  const safeEvidence = rawEvidence && typeof rawEvidence === "object" ? rawEvidence : {};
  const incomingGov =
    safeEvidence.legalGovernance && typeof safeEvidence.legalGovernance === "object"
      ? safeEvidence.legalGovernance
      : {};

  const govTenant = normalizeTenantCode(incomingGov.tenantId || "");
  if (govTenant && govTenant !== cleanTenant) {
    const err = new Error(
      `TENANT_MISMATCH: Conflicto de tenant en legalGovernance (${govTenant} vs ${cleanTenant}).`
    );
    err.code = "TENANT_MISMATCH";
    throw err;
  }

  const categoryUpper = String(
    safeEvidence.category || safeEvidence.scenarioId || ""
  ).toUpperCase();
  const cmdUpper = String(
    safeEvidence.commandCode ||
      safeEvidence.executedCommand ||
      safeEvidence.ms3vAudit?.executedCommand ||
      ""
  ).toUpperCase();

  const isLegalContext =
    incomingGov.isLegalContext === true ||
    categoryUpper.includes("LEGAL") ||
    categoryUpper.includes("JURID") ||
    categoryUpper.includes("FRIA") ||
    categoryUpper.includes("COMPLIANCE") ||
    cmdUpper.includes("LEGAL");

  const hitlRequired =
    typeof incomingGov.hitlRequired === "boolean"
      ? incomingGov.hitlRequired
      : Boolean(isLegalContext || safeEvidence.hitlRequired);

  const rawStatus = String(
    incomingGov.hitlStatus ||
      safeEvidence.hitlStatus ||
      (hitlRequired ? "PENDING_HUMAN_VERIFICATION" : "NOT_REQUIRED")
  )
    .trim()
    .toUpperCase();

  const hitlStatus = [
    "NOT_REQUIRED",
    "PENDING_HUMAN_VERIFICATION",
    "HUMAN_VERIFIED",
    "REJECTED"
  ].includes(rawStatus)
    ? rawStatus
    : hitlRequired
      ? "PENDING_HUMAN_VERIFICATION"
      : "NOT_REQUIRED";

  const defaultChecks = {
    officialSourceVerified: false,
    citationLiteralTextVerified: false,
    jurisdictionValidityDateChecked: false,
    confidentialDataProtected: true,
    humanFinalSignOff: false
  };

  const mergedChecks = {
    ...defaultChecks,
    ...(incomingGov.hitlChecklist && typeof incomingGov.hitlChecklist === "object"
      ? incomingGov.hitlChecklist
      : {}),
    ...(safeEvidence.hitlChecklist && typeof safeEvidence.hitlChecklist === "object"
      ? safeEvidence.hitlChecklist
      : {})
  };

  return {
    tenantId: cleanTenant,
    isLegalContext,
    aiIsResponsibleSubject: false,
    responsibilityChain:
      Array.isArray(incomingGov.responsibilityChain) && incomingGov.responsibilityChain.length > 0
        ? incomingGov.responsibilityChain
        : LEGAL_RESPONSIBILITY_CHAIN,
    hitlRequired,
    hitlStatus,
    hitlChecklist: {
      officialSourceVerified: Boolean(mergedChecks.officialSourceVerified),
      citationLiteralTextVerified: Boolean(mergedChecks.citationLiteralTextVerified),
      jurisdictionValidityDateChecked: Boolean(mergedChecks.jurisdictionValidityDateChecked),
      confidentialDataProtected: Boolean(mergedChecks.confidentialDataProtected),
      humanFinalSignOff: Boolean(mergedChecks.humanFinalSignOff)
    },
    verifiedBy: incomingGov.verifiedBy || safeEvidence.hitlVerifiedBy || null,
    verifiedAt: incomingGov.verifiedAt || safeEvidence.hitlVerifiedAt || null,
    precedentsReference:
      Array.isArray(incomingGov.precedentsReference) && incomingGov.precedentsReference.length > 0
        ? incomingGov.precedentsReference
        : LEGAL_PRECEDENTS_REFERENCE,
    governancePrinciple:
      incomingGov.governancePrinciple ||
      "La IA genera propuestas y no es sujeto responsable por sÃ­ sola; la verificaciÃ³n en fuente oficial, vigencia/jurisdicciÃ³n y firma final corresponden al responsable humano o entidad del tenant."
  };
}

export async function generateProofBundle(rawEvidence = {}, env = {}) {
  const safeEvidence = rawEvidence && typeof rawEvidence === "object" ? rawEvidence : {};
  const tenantId = resolveStrictTenant(safeEvidence);

  const isDeny =
    safeEvidence.decision === "DENY" ||
    safeEvidence.verdict === "RECHAZADO" ||
    safeEvidence.verdictCode === "REJECTED" ||
    safeEvidence.action === "BLOCKED" ||
    (Array.isArray(safeEvidence.rulesTriggered) &&
      safeEvidence.rulesTriggered.includes("ANTI_JAILBREAK_TRIGGERED")) ||
    Boolean(
      safeEvidence.verdict_data &&
        (safeEvidence.verdict_data.verdict === "RECHAZADO" ||
          safeEvidence.verdict_data.action === "DENY")
    );

  const category = String(
    safeEvidence.category || safeEvidence.scenarioId || "AUDITORIA_CONFORME"
  ).toUpperCase();

  let grantCategory = "KIT_DIGITAL_CYBERSECURITY";
  let eligibleItem = "Agente Perimetral L7 Ex-Ante (RAM Zero-Disk)";
  const dnshImpact = "ReducciÃ³n de consumo GPU por sanitizaciÃ³n previa en RAM";

  if (
    category.includes("PII") ||
    category.includes("DNI") ||
    category.includes("IBAN") ||
    category.includes("RGPD")
  ) {
    grantCategory = "KIT_CONSULTING_GAP_ANALYSIS";
    eligibleItem = "EvaluaciÃ³n de Impacto en Derechos Fundamentales (FRIA - EU AI Act)";
  } else if (
    category.includes("FINANCIAL") ||
    category.includes("DORA") ||
    category.includes("BANCA")
  ) {
    grantCategory = "IMPULSO_ECOSISTEMAS_IA";
    eligibleItem = "MÃ³dulo de Resiliencia Operativa Digital DORA (Reglamento UE 2022/2554)";
  } else if (category.includes("ISO") || safeEvidence.merkleRoot) {
    grantCategory = "INCIBE_CDTI_CYBERSECURITY";
    eligibleItem = "Evidencia Forense CriptogrÃ¡fica ISO/IEC 27037";
  }

  let payloadString = "";
  if (typeof safeEvidence.prompt === "string") {
    payloadString = safeEvidence.prompt;
  } else if (typeof safeEvidence.sanitizedPayload === "string") {
    payloadString = safeEvidence.sanitizedPayload;
  } else if (typeof safeEvidence.sanitized_payload === "string") {
    payloadString = safeEvidence.sanitized_payload;
  } else {
    try {
      payloadString = JSON.stringify(safeEvidence.prompt || safeEvidence.payload || "");
    } catch {
      payloadString = "";
    }
  }

  const payloadHash = await computeSha256(payloadString);
  const claimLevel = isDeny ? "VERIFIED" : "TESTED";

  const parsedDate = new Date(
    safeEvidence.timestamp || safeEvidence.created_at || Date.now()
  );
  const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();
  const signTimestamp = validDate.toISOString();
  const year = validDate.getUTCFullYear();

  const runId =
    safeEvidence.id ||
    safeEvidence.evidence_id ||
    `EV-L7-${payloadHash.substring(0, 10).toUpperCase()}`;
  const verdictId =
    safeEvidence.verdictId || `VRD-${year}-${String(runId).replace(/^EV-L7-/i, "")}`;
  const traceId =
    safeEvidence.trace_id || `tr_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;

  const legalGovernance = buildLegalGovernanceMetadata(safeEvidence, tenantId);

  const keyManager = new EnterpriseKeyManager(env);
  const canonicalSignPayload = `${tenantId}|${verdictId}|${traceId}|${payloadHash}|${signTimestamp}`;
  const ed25519Signature =
    safeEvidence.cryptoSeal ||
    (await keyManager.deriveEd25519Signature(canonicalSignPayload, tenantId));

  const TsaClass = TimestampingEngine?.default || TimestampingEngine;
  const tsaEngine = new TsaClass(
    env?.EXPEDIENTE_ID || env?.SAFE_CREATIVE_EXPEDIENTE_ID || "DEFAULT-EXPEDIENTE"
  );
  const externalTsaHash = safeEvidence.tsaHash || env?.SAFE_CREATIVE_TSA_HASH || null;
  const tsaSeal = await tsaEngine.sealTransaction(
    { tenantId, verdictId, payloadHash, ed25519Signature, timestamp: signTimestamp },
    externalTsaHash
  );

  const isQualifiedTSA = Boolean(
    safeEvidence.qualifiedTsaConfirmed ||
      (typeof tsaSeal.tsaHash === "string" &&
        !tsaSeal.tsaHash.startsWith("TSA-RFC3161-"))
  );

  const deterministicSuffix = (
    await computeSha256(`${tenantId}:${verdictId}:${payloadHash}`)
  )
    .substring(0, 10)
    .toUpperCase();

  return {
    ...safeEvidence,
    tenant: tenantId,
    tenant_id: tenantId,
    id: runId,
    evidence_id: runId,
    trace_id: traceId,
    verdictId,
    decision: isDeny ? "DENY" : "ALLOW",
    verdict: isDeny ? "RECHAZADO" : "PERMITIDO",
    hitlRequired: legalGovernance.hitlRequired,
    hitlStatus: legalGovernance.hitlStatus,
    legalGovernance,
    cryptoSeal: ed25519Signature,
    proofBundle: {
      tenantId,
      verdictId,
      payloadHash,
      ed25519Signature,
      publicKeyConfigured: keyManager.hasPublicKeyConfigured(tenantId),
      merkleRoot: safeEvidence.merkleRoot || tsaSeal.rootHash,
      tsaHash: tsaSeal.tsaHash,
      rfc3161Timestamp: signTimestamp,
      tsaTimestamp: tsaSeal.timestampUtc,
      isQualifiedTSA,
      policyVersion: safeEvidence.policyVersion || "v1.0.0",
      controlVersion: safeEvidence.controlVersion || "v1.0.0",
      runtimeVersion: "SGP-1.0-v8.5",
      systemId: safeEvidence.systemId || "SYS-L7-CORE",
      claimLevel,
      hitlRequired: legalGovernance.hitlRequired,
      hitlStatus: legalGovernance.hitlStatus,
      legalGovernance,
      auditStandard:
        "ISO/IEC 27037:2012 / EU AI Act Art. 12 & 14 / DORA UE 2022/2554"
    },
    grantMetadata: {
      grantCategory,
      eligibleItem,
      dnshImpact,
      auditStandard:
        safeEvidence.norma || safeEvidence.sub || "EU AI Act / DORA / ISO 27037",
      complianceCode:
        safeEvidence.complianceCode || `MS3V-GRANT-${deterministicSuffix}`
    }
  };
}

export default generateProofBundle;