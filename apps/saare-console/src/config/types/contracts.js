// saare-console/src/domain/contracts.js

export const CONSOLE_ROUTES = Object.freeze({
  OVERVIEW: {
    id: 'overview',
    path: '/overview',
    label: 'Resumen general',
    shortLabel: 'Resumen',
    description: 'Estado del nodo, indicadores operativos y actividad reciente.'
  },
  RUNTIME: {
    id: 'runtime',
    path: '/runtime',
    label: 'Seguridad operativa L7',
    shortLabel: 'Seguridad operativa L7',
    description: 'Conectividad PEP, evaluador ex-ante, directivas y protección.'
  },
  EVIDENCE: {
    id: 'evidence',
    path: '/evidence',
    label: 'Evidencias y custodia',
    shortLabel: 'Evidencias',
    description: 'Bóveda D1, firmas Ed25519, lotes Merkle, TSA y trazabilidad.'
  },
  GOVERNANCE: {
    id: 'governance',
    path: '/governance',
    label: 'Normativa cumplimiento',
    shortLabel: 'Normativa cumplimiento',
    description: 'FRIA Art. 27, SoA ISO/IEC 42001, plantillas y dossiers.'
  },
  ADMINISTRATION: {
    id: 'administration',
    path: '/administration',
    label: 'Administración y despliegue',
    shortLabel: 'Admin',
    description: 'Multi-tenant, roles, credenciales, agentes y manifiestos.'
  }
});

export const ROUTE_LIST = Object.freeze(Object.values(CONSOLE_ROUTES));

export function resolveRouteByPath(pathname = '') {
  const clean = String(pathname || '').trim().toLowerCase();
  const match = ROUTE_LIST.find((r) => clean === r.path || clean.startsWith(`${r.path}/`));
  return match || CONSOLE_ROUTES.OVERVIEW;
}

export const EXECUTION_STATUS = Object.freeze({
  VERIFIED: 'VERIFIED',
  PENDING: 'PENDING',
  FAILED: 'FAILED',
  NOT_RUN: 'NOT_RUN'
});

export const EVIDENCE_LIFECYCLE = Object.freeze({
  CREATED: 'CREATED',
  HASHED: 'HASHED',
  SIGNED: 'SIGNED',
  BATCHED: 'BATCHED',
  TSA_PENDING: 'TSA_PENDING',
  TSA_VERIFIED: 'TSA_VERIFIED',
  SEALED_FALLBACK_LOCAL: 'SEALED_FALLBACK_LOCAL',
  FAILED: 'FAILED'
});

export const EVIDENCE_LIFECYCLE_LABELS = Object.freeze({
  [EVIDENCE_LIFECYCLE.CREATED]: 'Registrada',
  [EVIDENCE_LIFECYCLE.HASHED]: 'Hash calculado',
  [EVIDENCE_LIFECYCLE.SIGNED]: 'Firmada (Ed25519)',
  [EVIDENCE_LIFECYCLE.BATCHED]: 'Incluida en lote Merkle',
  [EVIDENCE_LIFECYCLE.TSA_PENDING]: 'TSA pendiente',
  [EVIDENCE_LIFECYCLE.TSA_VERIFIED]: 'Sello TSA confirmado',
  [EVIDENCE_LIFECYCLE.SEALED_FALLBACK_LOCAL]: 'Contingencia local (sin TSA externo)',
  [EVIDENCE_LIFECYCLE.FAILED]: 'Error de integridad'
});

export const DOCUMENT_LIFECYCLE = Object.freeze({
  DRAFT: 'BORRADOR',
  REVIEWED: 'REVISADO',
  APPROVED: 'APROBADO'
});

export const RISK_SEVERITIES = Object.freeze({
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW'
});

export const L7_VERDICTS = Object.freeze({
  ALLOW: 'ALLOW',
  DENY: 'DENY',
  SANITIZED: 'SANITIZED',
  REVIEW: 'REVIEW'
});

export const ROLES = Object.freeze({
  PLATFORM_ADMIN: 'PLATFORM_ADMIN',
  TENANT_ADMIN: 'TENANT_ADMIN',
  SECURITY_OPERATOR: 'SECURITY_OPERATOR',
  FORENSIC_AUDITOR: 'FORENSIC_AUDITOR',
  GRC_OFFICER: 'GRC_OFFICER',
  READ_ONLY: 'READ_ONLY'
});

const ROLE_ALIASES = Object.freeze({
  PLATFORM_ADMIN: ROLES.PLATFORM_ADMIN,
  SUPER_ADMIN: ROLES.PLATFORM_ADMIN,
  CISO_ADMIN: ROLES.PLATFORM_ADMIN,
  TENANT_ADMIN: ROLES.TENANT_ADMIN,
  ADMIN: ROLES.TENANT_ADMIN,
  SECURITY_OPERATOR: ROLES.SECURITY_OPERATOR,
  OPERATOR: ROLES.SECURITY_OPERATOR,
  FORENSIC_AUDITOR: ROLES.FORENSIC_AUDITOR,
  AUDITOR: ROLES.FORENSIC_AUDITOR,
  TECHNICAL_AUDITOR: ROLES.FORENSIC_AUDITOR,
  GRC_OFFICER: ROLES.GRC_OFFICER,
  COMPLIANCE: ROLES.GRC_OFFICER,
  READ_ONLY: ROLES.READ_ONLY,
  VIEWER: ROLES.READ_ONLY
});

export function normalizeRole(rawRole = '') {
  const key = String(rawRole || '').trim().toUpperCase();
  return ROLE_ALIASES[key] || ROLES.READ_ONLY;
}

export const CONSOLE_ACTIONS = Object.freeze({
  VIEW_OVERVIEW: 'VIEW_OVERVIEW',
  EVALUATE_SIMULATION: 'EVALUATE_SIMULATION',
  EXECUTE_L7_INFERENCE: 'EXECUTE_L7_INFERENCE',
  TOGGLE_DIRECTIVE: 'TOGGLE_DIRECTIVE',
  TOGGLE_TENANT_RULES: 'TOGGLE_TENANT_RULES',
  TRIGGER_KILL_SWITCH: 'TRIGGER_KILL_SWITCH',
  PURGE_RAM_SESSION: 'PURGE_RAM_SESSION',
  SYNC_VAULT: 'SYNC_VAULT',
  VERIFY_SIGNATURE: 'VERIFY_SIGNATURE',
  VERIFY_MERKLE_INCLUSION: 'VERIFY_MERKLE_INCLUSION',
  SEAL_MERKLE_BATCH: 'SEAL_MERKLE_BATCH',
  EXPORT_CUSTODY: 'EXPORT_CUSTODY',
  EXPORT_LEC_ACTA: 'EXPORT_LEC_ACTA',
  RUN_FRIA_ASSESSMENT: 'RUN_FRIA_ASSESSMENT',
  EXPORT_GRC_PACKAGE: 'EXPORT_GRC_PACKAGE',
  EXPORT_GRANT_DOSSIER: 'EXPORT_GRANT_DOSSIER',
  EXPORT_OFFICIAL_REPORT: 'EXPORT_OFFICIAL_REPORT',
  MANAGE_TENANTS: 'MANAGE_TENANTS',
  MANAGE_CREDENTIALS: 'MANAGE_CREDENTIALS',
  DOWNLOAD_DEPLOYMENT_ASSETS: 'DOWNLOAD_DEPLOYMENT_ASSETS'
});

const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.PLATFORM_ADMIN]: new Set(Object.values(CONSOLE_ACTIONS)),
  [ROLES.TENANT_ADMIN]: new Set([
    CONSOLE_ACTIONS.VIEW_OVERVIEW,
    CONSOLE_ACTIONS.EVALUATE_SIMULATION,
    CONSOLE_ACTIONS.EXECUTE_L7_INFERENCE,
    CONSOLE_ACTIONS.TOGGLE_DIRECTIVE,
    CONSOLE_ACTIONS.TOGGLE_TENANT_RULES,
    CONSOLE_ACTIONS.TRIGGER_KILL_SWITCH,
    CONSOLE_ACTIONS.PURGE_RAM_SESSION,
    CONSOLE_ACTIONS.SYNC_VAULT,
    CONSOLE_ACTIONS.VERIFY_SIGNATURE,
    CONSOLE_ACTIONS.VERIFY_MERKLE_INCLUSION,
    CONSOLE_ACTIONS.SEAL_MERKLE_BATCH,
    CONSOLE_ACTIONS.EXPORT_CUSTODY,
    CONSOLE_ACTIONS.EXPORT_LEC_ACTA,
    CONSOLE_ACTIONS.RUN_FRIA_ASSESSMENT,
    CONSOLE_ACTIONS.EXPORT_GRC_PACKAGE,
    CONSOLE_ACTIONS.EXPORT_GRANT_DOSSIER,
    CONSOLE_ACTIONS.EXPORT_OFFICIAL_REPORT,
    CONSOLE_ACTIONS.MANAGE_CREDENTIALS,
    CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS
  ]),
  [ROLES.SECURITY_OPERATOR]: new Set([
    CONSOLE_ACTIONS.VIEW_OVERVIEW,
    CONSOLE_ACTIONS.EVALUATE_SIMULATION,
    CONSOLE_ACTIONS.EXECUTE_L7_INFERENCE,
    CONSOLE_ACTIONS.TOGGLE_DIRECTIVE,
    CONSOLE_ACTIONS.TOGGLE_TENANT_RULES,
    CONSOLE_ACTIONS.TRIGGER_KILL_SWITCH,
    CONSOLE_ACTIONS.PURGE_RAM_SESSION,
    CONSOLE_ACTIONS.SYNC_VAULT,
    CONSOLE_ACTIONS.VERIFY_SIGNATURE,
    CONSOLE_ACTIONS.VERIFY_MERKLE_INCLUSION,
    CONSOLE_ACTIONS.DOWNLOAD_DEPLOYMENT_ASSETS
  ]),
  [ROLES.FORENSIC_AUDITOR]: new Set([
    CONSOLE_ACTIONS.VIEW_OVERVIEW,
    CONSOLE_ACTIONS.EVALUATE_SIMULATION,
    CONSOLE_ACTIONS.SYNC_VAULT,
    CONSOLE_ACTIONS.VERIFY_SIGNATURE,
    CONSOLE_ACTIONS.VERIFY_MERKLE_INCLUSION,
    CONSOLE_ACTIONS.SEAL_MERKLE_BATCH,
    CONSOLE_ACTIONS.EXPORT_CUSTODY,
    CONSOLE_ACTIONS.EXPORT_LEC_ACTA,
    CONSOLE_ACTIONS.EXPORT_OFFICIAL_REPORT
  ]),
  [ROLES.GRC_OFFICER]: new Set([
    CONSOLE_ACTIONS.VIEW_OVERVIEW,
    CONSOLE_ACTIONS.RUN_FRIA_ASSESSMENT,
    CONSOLE_ACTIONS.EXPORT_GRC_PACKAGE,
    CONSOLE_ACTIONS.EXPORT_GRANT_DOSSIER,
    CONSOLE_ACTIONS.EXPORT_OFFICIAL_REPORT
  ]),
  [ROLES.READ_ONLY]: new Set([CONSOLE_ACTIONS.VIEW_OVERVIEW])
});

export function canPerformAction(rawRole, action) {
  const role = normalizeRole(rawRole);
  const allowed = ROLE_PERMISSIONS[role];
  return allowed ? allowed.has(action) : false;
}

function pickFirstString(...values) {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

function deterministicFallbackId(seed = '') {
  const clean = String(seed || 'trace');
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tr_${(hash >>> 0).toString(36)}`;
}

function normalizeVerdictCode(rawVerdict = '', blocked = false, sanitized = false) {
  const v = String(rawVerdict || '').trim().toUpperCase();
  if (blocked || v.includes('DENY') || v.includes('BLOCK') || v.includes('RECHAZ')) {
    return L7_VERDICTS.DENY;
  }
  if (sanitized || v.includes('SANITIZ') || v.includes('DETOX') || v.includes('REDACT')) {
    return L7_VERDICTS.SANITIZED;
  }
  if (v.includes('REVIEW') || v.includes('REVISION')) {
    return L7_VERDICTS.REVIEW;
  }
  return L7_VERDICTS.ALLOW;
}

function normalizeSeverityCode(rawSeverity = '') {
  const s = String(rawSeverity || '').trim().toUpperCase();
  if (s.includes('CRIT')) return RISK_SEVERITIES.CRITICAL;
  if (s.includes('HIGH') || s.includes('ALT')) return RISK_SEVERITIES.HIGH;
  if (s.includes('MED')) return RISK_SEVERITIES.MEDIUM;
  return RISK_SEVERITIES.LOW;
}

export function normalizeNodeStatus(raw = {}, fallbackTenant = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const statusRaw = String(src.status || '').trim().toUpperCase();
  const isHealthy =
    statusRaw === 'HEALTHY' ||
    statusRaw === 'OPERATIVO' ||
    statusRaw === 'OK' ||
    src.ok === true;

  return {
    nodeId: pickFirstString(src.nodeId, src.node, src.service, 'SAARE-EDGE-PEP'),
    tenantId: pickFirstString(src.tenantId, src.tenant, fallbackTenant),
    mode: pickFirstString(src.mode, 'FAIL-CLOSED'),
    status: isHealthy ? 'OPERATIVO' : statusRaw || 'NO_DISPONIBLE',
    healthy: isHealthy,
    latencyP99Ms: Number(src.latencyP99Ms ?? src.latencyMs ?? 0) || 0,
    activePolicies: Number(src.activePolicies ?? src.activeScenarios ?? 0) || 0,
    trustAnchor: pickFirstString(src.trustAnchor),
    vaultSource: pickFirstString(src.vaultSource),
    checkedAt: new Date().toISOString()
  };
}

export function normalizeTraceRecord(raw = {}, fallbackTenant = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const evidenceId = pickFirstString(
    src.evidenceId,
    src.evidence_id,
    src.traceId,
    src.trace_id,
    src.id
  );
  const hash = pickFirstString(
    src.hash,
    src.chainHash,
    src.chain_hash,
    src.ms3vIntegrityHash,
    src.ms3v_hash,
    src.sanitized_payload_hash,
    src.sha256
  );
  const batchId = pickFirstString(src.batchId, src.batch_id, src.merkleBatchId);
  const tsaRaw = String(src.tsaStatus || src.tsa_status || '').trim().toUpperCase();

  let lifecycle = EVIDENCE_LIFECYCLE.CREATED;
  if (tsaRaw === 'TSA_VERIFIED' || tsaRaw === 'QUALIFIED_CONFIRMED') {
    lifecycle = EVIDENCE_LIFECYCLE.TSA_VERIFIED;
  } else if (tsaRaw === 'SEALED_FALLBACK_LOCAL' || tsaRaw.includes('FALLBACK')) {
    lifecycle = EVIDENCE_LIFECYCLE.SEALED_FALLBACK_LOCAL;
  } else if (batchId) {
    lifecycle = EVIDENCE_LIFECYCLE.BATCHED;
  } else if (src.signature || src.ed25519Signature) {
    lifecycle = EVIDENCE_LIFECYCLE.SIGNED;
  } else if (hash) {
    lifecycle = EVIDENCE_LIFECYCLE.HASHED;
  }

  const signatureStatus =
    src.signatureVerified === true || src.merkleVerified === true
      ? EXECUTION_STATUS.VERIFIED
      : src.signatureVerified === false
        ? EXECUTION_STATUS.FAILED
        : EXECUTION_STATUS.NOT_RUN;

  const ts = pickFirstString(src.timestamp, src.created_at, src.createdAt, src.timestamp_utc);
  const promptPreview = pickFirstString(
    src.prompt,
    src.instruction,
    src.promptPreview,
    src.sanitized_payload,
    '—'
  );
  const sanitizedInRam = Boolean(src.sanitizedInRam ?? src.sanitized);

  return {
    id: evidenceId || deterministicFallbackId(`${fallbackTenant}|${ts}|${hash}|${promptPreview}`),
    evidenceId,
    traceId: pickFirstString(src.traceId, src.trace_id, evidenceId),
    tenantId: pickFirstString(src.tenantId, src.tenant_id, src.tenant, fallbackTenant),
    user: pickFirstString(src.user, src.actor, src.user_email),
    timestamp: ts,
    promptPreview,
    verdict: normalizeVerdictCode(
      src.verdict || src.decision,
      Boolean(src.blocked),
      sanitizedInRam
    ),
    rawVerdict: pickFirstString(src.verdict, src.decision, 'ALLOW'),
    policyVersion: pickFirstString(src.policyVersion, src.policy_version, src.scenarioId, 'SGP-1.0'),
    hash,
    signatureStatus,
    batchId,
    tsaStatus: tsaRaw || (batchId ? 'TSA_PENDING' : 'NOT_RUN'),
    lifecycle,
    lifecycleLabel: EVIDENCE_LIFECYCLE_LABELS[lifecycle] || lifecycle,
    latencyMs: Number(src.latencyMs ?? src.latency_ms ?? 0) || 0,
    provider: pickFirstString(src.provider, src.modelProvider),
    reason: pickFirstString(src.reason, src.blockReason, src.message)
  };
}

export function normalizeComplianceFinding(raw = {}, index = 0) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = pickFirstString(
    src.id,
    src.findingId,
    src.code,
    `FND-${String(index + 1).padStart(3, '0')}`
  );
  return {
    id,
    title: pickFirstString(src.title, src.control, src.summary, 'Hallazgo de control'),
    framework: pickFirstString(src.framework, src.standard, src.norma, 'ISO/IEC 42001'),
    severity: normalizeSeverityCode(src.severity || src.risk),
    status: pickFirstString(src.status, 'OPEN').toUpperCase(),
    owner: pickFirstString(src.owner, src.assignee, src.actor, '—'),
    updatedAt: pickFirstString(src.updatedAt, src.updated_at, src.timestamp, ''),
    detail: pickFirstString(src.detail, src.description, src.reason, '')
  };
}

export function normalizeGovernanceSummary(raw = {}, fallbackTenant = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const controlsEffective = Number(src.controlsEffective ?? src.compliantControls ?? 0) || 0;
  const controlsWithIssues = Number(src.controlsWithIssues ?? src.partialControls ?? 0) || 0;
  const controlsPending = Number(src.controlsPending ?? src.nonCompliantControls ?? 0) || 0;
  const totalControls =
    Number(src.totalControls ?? controlsEffective + controlsWithIssues + controlsPending) || 0;

  const compliancePercent =
    src.complianceScore !== undefined && src.complianceScore !== null
      ? Number(src.complianceScore) || 0
      : totalControls > 0
        ? Number(((controlsEffective / totalControls) * 100).toFixed(1))
        : 0;

  const findings = Array.isArray(src.findings)
    ? src.findings.map((item, idx) => normalizeComplianceFinding(item, idx))
    : [];

  return {
    tenantId: pickFirstString(src.tenantId, src.tenant, fallbackTenant),
    openRisks: Number(src.openRisks ?? 0) || 0,
    controlsTested: Number(src.controlsTested ?? totalControls) || 0,
    auditFindings: Number(src.auditFindings ?? findings.length) || 0,
    complianceScore: compliancePercent,
    controlsBreakdown: {
      total: totalControls,
      effective: controlsEffective,
      withIssues: controlsWithIssues,
      pending: controlsPending
    },
    trendSeries: Array.isArray(src.trendSeries) ? src.trendSeries : [],
    riskMatrix: Array.isArray(src.riskMatrix) ? src.riskMatrix : [],
    findings
  };
}

export function normalizeVerdictResponse(raw = {}, options = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const isSimulation = Boolean(options.simulation);
  const enforcement = src.enforcement && typeof src.enforcement === 'object' ? src.enforcement : {};
  const inference = src.inference && typeof src.inference === 'object' ? src.inference : {};
  const sanitizedInRam = Boolean(enforcement.sanitizedInRam ?? src.sanitizedInRam);

  const verdict = normalizeVerdictCode(
    enforcement.verdict || src.decision || src.verdict,
    src.decision === 'DENY' || src.success === false,
    sanitizedInRam
  );

  const traceId = pickFirstString(
    src.trace_id,
    src.traceId,
    src.evidence_id,
    enforcement.traceId
  );

  const hash = pickFirstString(
    enforcement.ms3vIntegrityHash,
    src.hash,
    src.chainHash,
    src.evidence_hash
  );

  const rawVerdictUpper = String(src.verdict || enforcement.verdict || '').trim().toUpperCase();
  const httpStatus = Number(src.httpStatus ?? src.status ?? 0) || 0;
  const isTransportOrAuthFailure =
    httpStatus === 401 ||
    httpStatus >= 500 ||
    rawVerdictUpper === 'UNAUTHORIZED_401' ||
    rawVerdictUpper === 'FAIL_CLOSED' ||
    rawVerdictUpper === 'LOCAL_SIDECAR_UNREACHABLE' ||
    (Boolean(src.error) && verdict === L7_VERDICTS.DENY && !traceId);

  return {
    ok: !isTransportOrAuthFailure && verdict !== L7_VERDICTS.DENY,
    simulation: isSimulation,
    executionStatus: isTransportOrAuthFailure ? EXECUTION_STATUS.FAILED : EXECUTION_STATUS.VERIFIED,
    httpStatus,
    verdict,
    rawDecision: pickFirstString(src.decision, enforcement.verdict, verdict),
    traceId,
    evidenceId: pickFirstString(src.evidence_id, src.evidenceId, traceId),
    tenantId: pickFirstString(src.tenant, src.tenant_id, options.tenantId),
    hash,
    latencyMs: Number(enforcement.latencyMs ?? src.latencyMs ?? src.latency_ms ?? 0) || 0,
    piiDetected: Boolean(enforcement.piiDetected ?? src.piiDetected ?? src.threat_detected),
    sanitizedInRam,
    provider: pickFirstString(inference.provider, src.provider, isSimulation ? 'SIMULATOR_RAM' : ''),
    responseContent: pickFirstString(inference.responseContent, src.responseContent, src.output),
    rulesApplied: Array.isArray(src.rulesApplied)
      ? src.rulesApplied
      : Array.isArray(enforcement.rulesApplied)
        ? enforcement.rulesApplied
        : [],
    error: pickFirstString(src.error, isTransportOrAuthFailure ? src.message : ''),
    message: pickFirstString(src.message, src.error)
  };
}

export function normalizeBatchSealResponse(raw = {}, fallbackTenant = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const batchId = pickFirstString(src.batchId, src.batch_id, src.seal_id);
  const merkleRoot = pickFirstString(src.merkleRoot, src.merkle_root, src.root, src.receipt_hash);
  const tsaStatusRaw = String(src.tsaStatus || src.tsa_status || src.tsaMode || src.status || '')
    .trim()
    .toUpperCase();

  let lifecycle = EVIDENCE_LIFECYCLE.FAILED;
  let status = EXECUTION_STATUS.FAILED;

  if (batchId && merkleRoot) {
    if (tsaStatusRaw === 'TSA_VERIFIED' || tsaStatusRaw === 'QUALIFIED_CONFIRMED') {
      lifecycle = EVIDENCE_LIFECYCLE.TSA_VERIFIED;
      status = EXECUTION_STATUS.VERIFIED;
    } else if (tsaStatusRaw.includes('FALLBACK') || tsaStatusRaw === 'SEALED_FALLBACK_LOCAL') {
      lifecycle = EVIDENCE_LIFECYCLE.SEALED_FALLBACK_LOCAL;
      status = EXECUTION_STATUS.PENDING;
    } else {
      lifecycle = EVIDENCE_LIFECYCLE.TSA_PENDING;
      status = EXECUTION_STATUS.PENDING;
    }
  }

  const ok = Boolean(batchId && merkleRoot);

  return {
    ok,
    status,
    lifecycle,
    lifecycleLabel: EVIDENCE_LIFECYCLE_LABELS[lifecycle] || lifecycle,
    batchId,
    tenantId: pickFirstString(src.tenantId, src.tenant, fallbackTenant),
    merkleRoot,
    leavesCount: Number(src.leavesCount ?? src.count ?? src.totalLeaves ?? 0) || 0,
    tsaStatus: tsaStatusRaw || (batchId ? 'TSA_PENDING' : 'FAILED'),
    tsaTokenRef: pickFirstString(src.tsaTokenRef, src.tsaReference, src.rfc3161Token),
    custodyQuorum: pickFirstString(src.custodyQuorum, src.custodyMode, '2-DE-3'),
    sealedAt: pickFirstString(src.sealedAt, src.timestamp, src.timestamp_utc, new Date().toISOString()),
    error: ok
      ? ''
      : pickFirstString(src.error, src.message, 'No se pudo completar el sellado del lote.'),
    raw: src
  };
}

export function normalizeSignatureVerifyResponse(raw = {}, targetHash = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const confirmed =
    src.verified === true ||
    src.valid === true ||
    String(src.status || '').toUpperCase() === 'VERIFIED';

  return {
    operation: pickFirstString(src.operation, 'VERIFY_ED25519'),
    status: confirmed ? EXECUTION_STATUS.VERIFIED : EXECUTION_STATUS.FAILED,
    verified: confirmed,
    traceId: pickFirstString(src.trace_id, src.traceId),
    keyId: pickFirstString(src.key_id, src.keyId),
    payloadDigest: pickFirstString(src.payload_digest, src.leafHash, targetHash),
    merkleRoot: pickFirstString(src.merkleRoot, src.merkle_root),
    verificationMethod: pickFirstString(src.verification_method, 'ED25519'),
    verifiedAt: confirmed ? pickFirstString(src.verified_at, new Date().toISOString()) : '',
    error: confirmed
      ? ''
      : pickFirstString(src.error, src.message, 'Verificación no confirmada por el servidor.')
  };
}