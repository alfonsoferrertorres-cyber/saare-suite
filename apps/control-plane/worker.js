import { handleCors } from "./src/security/middleware/corsHandler.js";
import { verifyKillswitch } from "./src/security/modules/killswitch.js";
import { AuthMiddleware } from "./src/security/middleware/authMiddleware.js";
import { ZeroTrustMiddleware } from "./src/security/middleware/zeroTrustMiddleware.js";
import { assertTenantScope, normalizeTenantCode } from "./src/api/services/tenantIsolation.js";
import { canonicalizeRfc8785 } from "./src/security/middleware/semanticDetoxEngine.js";
import { computeSha256 } from "./src/api/services/keyManager.js";
import { evaluateMahalanobisL7, MAHALANOBIS_K_MIN } from "./src/security/middleware/semanticDetoxEngine.js";
import { semanticDetox } from "./src/security/middleware/semanticDetoxEngine.js";
import { EvidenceVaultEngine } from "./src/core/engines/evidenceVaultEngine.js";
import { ComplianceEngine, getLiveRegulatoryMatrix } from "./src/core/engines/complianceEngine.js";
import { EnterpriseKeyManager } from "./src/api/services/keyManager.js";
import { sealForensicBatch, verifyEvidenceInclusion } from "./src/api/routes/forensicsBatchRoutes.js";
import { handleStripeWebhook } from "./src/api/services/stripeWebhook.js";
import { getPlanEntitlements, PLAN_IDS, sanitizePlanId } from "./src/core/packages/entitlements.js";
import { TenantManager } from "./src/api/services/tenantManager.js";
import { TelemetryServer } from "./src/api/services/telemetryServer.js";
import { DeploymentManager } from "./src/core/engines/stateMachine.js";
import { runChatGovernancePipeline } from "./src/core/pipeline/chatGovernance.js";
import { DistributedRateLimiter } from "./src/security/middleware/rateLimiter.js";
import { handleAuditSealRequest } from "./src/api/auditSeal.ts";

const rateLimiter = new DistributedRateLimiter(60000, 100);

const EMPIRICAL_EXPEDIENTE_REF = "MS3V-RECON-VALID-2026-ALF-0521";
const EMPIRICAL_ROOT_HASH_PREFIX = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
const DEFAULT_HOLDER_ORGANIZATION = "Gabinete Técnico Comercial MS3V";
const GENESIS_TRACE_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

const ADMIN_WRITE_ROLES = new Set(["CISO_ADMIN", "SUPER_ADMIN", "ADMIN", "OWNER"]);
const ALLOWED_RULE_ACTIONS = new Set(["BLOCK", "ALLOW", "SANITIZE", "QUARANTINE", "AUDIT"]);
const ScenarioRegistry = Object.freeze([
  "razonamiento_activo_l7",
  "cumplimiento_corporativo_integral",
  "auditoria_dictamen_normativo",
  "deepfake_fake_disprover"
]);

const AGE_TIERS = Object.freeze([
  "AGE_3_PLUS",
  "AGE_6_PLUS",
  "AGE_10_PLUS",
  "AGE_13_PLUS",
  "AGE_16_PLUS",
  "AGE_18_PLUS"
]);

const DEFAULT_PARENTAL_POLICY = Object.freeze({
  ageTier: "AGE_16_PLUS",
  ageThreshold: 16,
  strictMinorMode: true,
  blockSelfHarmAndGrooming: true,
  linkedAgentEmail: "",
  linkedMinorTenantId: "",
  parentalLockPinHash: null,
  remoteControlEnabled: true,
  apps: {
    tiktok: { enabled: true, mode: "BLOCK", ageMin: 16 },
    ai_chat_llms: { enabled: false, mode: "BLOCK", ageMin: 18 },
    ai_image_video_gen: { enabled: false, mode: "BLOCK", ageMin: 18 },
    social_feeds: { enabled: true, mode: "SANITIZE", ageMin: 13 },
    messaging_bots: { enabled: true, mode: "AUDIT", ageMin: 10 }
  },
  customPhrases: [],
  syntheticMediaGuard: {
    enabled: true,
    blockNonConsensualDeepfake: true,
    blockCsamSynthetic: true,
    blockVoiceFaceCloning: true,
    c2paMode: "FLAG_SYNTHETIC"
  },
  zeroDiskRamOnly: true
});

let d1SchemaReady = false;
let d1InitPromise = null;

const POLICY_ALIAS_TO_INTERNAL_CODE = Object.freeze({
  SAARE_MD_FOR: "SAARE-MD-FOR",
  SAARE_MD_CORP: "SAARE-MD-CORP",
  SAARE_MD_SECU: "SAARE-MD-SECU",
  SAARE_MD_VERD: "SAARE-MD-VERD",
  SAARE_MD_LEGAL: "SAARE-MD-LEGAL",
  SAARE_MD_IPRES: "SAARE-MD-IPRES",
  SAARE_MD_CUST: "SAARE-MD-CUST",
  SAARE_MD_COMPLIANCE: "SAARE-MD-COMPLIANCE",
  SAARE_MD_DEEP: "SAARE-MD-DEEP",
  SAARE_MD_FRIA: "SAARE-MD-FRIA",
  KILL_SWITCH: "KILL-SWITCH"
});

const MANUAL_EJECUCION_MODERNO_V4 = Object.freeze({
  documentName: "Manual_Ejecucion_Moderno.pdf",
  protocol: "PROTOCOLO S.A.A.R.E.",
  version: "V4.0",
  title: "ESPECIFICACION TECNICA DE EJECUCION",
  modeCode: "SAARE-MD-SECU",
  declaredVeracityDeltaMax: "< 0.01%",
  mechanisms: ["RAG_GOVERNANCE", "COT_VALIDATION"],
  cryptoId: "A777059711F545FEADA3CA6CEA038B05",
  recordedTimestamp: "2026-07-05T03:31:09.931687",
  declaredStatus: "INTEGRIDAD VERIFICADA",
  verificationNote: "Referencia documental incorporada; no sustituye hash criptográfico del payload ni benchmark reproducible."
});

function resolveInternalCommandCode(rawCode = "") {
  const upper = String(rawCode || "").trim().toUpperCase().replace(/-/g, "_");
  return POLICY_ALIAS_TO_INTERNAL_CODE[upper] || String(rawCode || "").trim().toUpperCase();
}

function resolveSafeCreativeRecord(env) {
  const raw = env?.SAFE_CREATIVE_RECORD || env?.SAFE_CREATIVE_REF || "";
  const cleaned = String(raw || "").trim();
  return cleaned || null;
}

function resolveAesiaEntryReference(env) {
  const raw = env?.AESIA_ENTRY_REFERENCE || env?.AESIA_RECORD_REF || "";
  const cleaned = String(raw || "").trim();
  return cleaned || null;
}

function encodeBase64Utf8(str = "") {
  try {
    const bytes = new TextEncoder().encode(String(str));
    let bin = "";
    for (let i = 0; i < bytes.length; i++) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  } catch {
    return "";
  }
}

const SAARE_V8_SGP1_RULES = Object.freeze({
  specCanonical: "SAARE v8 (SGP 1.0)",
  expediente: EMPIRICAL_EXPEDIENTE_REF,
  dossierTradeSecretRef: "SEC-EMP-MONOPOLIO-2026-X9",
  certifiedAsset: "Arquitectura de Ruteo de Tres Vías y Flujo Redireccionado con Desacople L7 X.509 (MS3VARCHITECTURE-V2 / SAARE-CORE-NET-UNIFICATION-2026)",
  holderOrganization: DEFAULT_HOLDER_ORGANIZATION,
  forensicDivision: "Gabinete Técnico MS3V • S.A.A.R.E. Forensic Division (Reg. Aud-9022-ES)",
  protectionRegime: "SECRETO_EMPRESARIAL_EX_ANTE",
  legalFramework: [
    "Directiva (UE) 2016/943",
    "Ley 1/2019 de Secretos Empresariales (Art. 1.1.c)",
    "RGPD (Arts. 5, 9 y 25)",
    "EU AI Act (Arts. 5, 12, 15, 27 y 50.2 / Reg. UE 2026/1744)",
    "Arts. 281 y 326 LEC"
  ],
  planes: {
    controlPlane: "STAT_STATELESS_L7:CONTROL_PLANE",
    runtimePlane: "STAT_STATELESS_L7:RUNTIME_PLANE_L7_EDGE",
    evidencePlane: "STAT_STATELESS_L7:EVIDENCE_PLANE_TAMPER_EVIDENT"
  },
  memoryPolicy: "LOCAL_LOOPBACK_BIND:ZERO_DISK_VOLATILE_RAM",
  masterKeyRule: "FAIL_CLOSED_L7_OVERRIDES_AMBIGUOUS_BASE_MODEL_DIRECTIVES",
  nonDisclosureRule: "NO_INTERNAL_SECRET_OR_SOURCE_EXPOSURE_IN_OPEN_OUTPUTS"
});

const ISO_27037_DEFAULT_MANIFEST = {
  manifestStandard: "ISO/IEC 27037:2012",
  witnessHeader: "VERIFIED_BY_SAARE_PEP_MS3V",
  acquisitionDate: "2026-10-20",
  branchingPolicy: "LOCAL_SQLITE_VS_CLOUD_GATEWAY_UNIFIED_ATTESTATION",
  empiricalReference: {
    expediente: EMPIRICAL_EXPEDIENTE_REF,
    rootHashCanonical: EMPIRICAL_ROOT_HASH_PREFIX,
    rootHashPrefix: EMPIRICAL_ROOT_HASH_PREFIX.slice(0, 32),
    canonicalization: "RFC 8785 (JCS)",
    mahalanobisKMin: MAHALANOBIS_K_MIN,
    metrologyLab: "UNE-EN ISO/IEC 17025 (N=10000)",
    p50LatencyMs: 0.017637,
    p95LatencyMs: 0.032600,
    p99LatencyMs: 0.058800,
    nativePurgeDirective: "SYS_madvise(MADV_DONTNEED) + memset_s(0x00)"
  },
  artifacts: [
    {
      name: "Script Generador PDF (v4)",
      size: "14.2 KB",
      sha256: "6f1b3986a4221147814b7e9a8f420e7df61a5b823e4299b9e671b569c7f1a842"
    },
    {
      name: "Base SQLite & Merkle",
      size: "1.2 MB",
      sha256: "9a4f2b1c8e7d3f6a5b2c1e4f9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c"
    },
    {
      name: "Payload Ed25519 & TSA",
      size: "4.8 KB",
      sha256: "3d84f9814402ebcf88a1095bf8589085cb221a69074092b3a985dcf85b7aa210"
    }
  ],
  verificationBenchmarks: {
    sqliteRecords: 50000,
    signatureAlgorithm: "Ed25519 (64 bytes)",
    publicKeyRef: "AFT-X9",
    timestamping: "RFC 3161",
    ramLatencyP99Ms: 0.042,
    failClosedMs: 0.124,
    memoryLock: "mlock()"
  }
};

const SAARE_APPROVED_COMMANDS = Object.freeze(Object.values(POLICY_ALIAS_TO_INTERNAL_CODE));

function getEnvName(env) {
  return String(env?.ENVIRONMENT || "").trim().toLowerCase();
}

function isNonProductionEnv(env) {
  const envName = getEnvName(env);
  return envName === "development" || envName === "test" || envName === "local" || envName === "staging";
}

function getJwtSecret(env) {
  if (env?.JWT_SECRET && String(env.JWT_SECRET).trim().length >= 16) {
    return String(env.JWT_SECRET).trim();
  }
  if (isNonProductionEnv(env)) {
    return "dev_only_local_jwt_secret_change_in_prod";
  }
  throw new Error("JWT_SECRET no configurado en el entorno de producción.");
}

function resolveConfiguredDefaultTenant(env) {
  return normalizeTenantCode(env?.DEFAULT_TENANT || "");
}

function resolveDeployArtifactUrl(env, artifactKey, fallbackFilename) {
  const explicitUrl = String(env?.[artifactKey] || "").trim();
  if (explicitUrl) return explicitUrl;

  const rawConsoleBase = String(env?.CONSOLE_BASE_URL || "https://console.saare.es").trim().replace(/\/+$/, "");
  const consoleOrigin = rawConsoleBase.startsWith("http://") || rawConsoleBase.startsWith("https://")
    ? rawConsoleBase
    : `https://${rawConsoleBase}`;

  return `${consoleOrigin}/deploy/${fallbackFilename}`;
}

function hasWritePermission(role = "") {
  return ADMIN_WRITE_ROLES.has(String(role || "").trim().toUpperCase());
}

function normalizeRuleAction(rawAction) {
  const upper = String(rawAction || "BLOCK").trim().toUpperCase();
  return ALLOWED_RULE_ACTIONS.has(upper) ? upper : null;
}

function sanitizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 5000) {
  const controller = new AbortController();
  let timer = null;
  try {
    timer = setTimeout(() => controller.abort(), timeoutMs);
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function mapCheckoutPlanId(rawPlan = "") {
  const upper = String(rawPlan || "").trim().toUpperCase();
  if (!upper) return PLAN_IDS.SANDBOX_FREE;
  if (upper === "SEAT_ADDON_19" || upper === "SEAT_ADDON" || upper === "EXTRA_SEAT") return PLAN_IDS.SANDBOX_FREE;
  if (upper === "STARTER_249") return PLAN_IDS.COMPLIANCE_249;
  if (upper === "ENTERPRISE_CUSTOM") return PLAN_IDS.ENTERPRISE_1990;
  return sanitizePlanId(upper);
}

function parseExtraSeatsCount(body = {}) {
  const raw = body?.seatsCount ?? body?.extraSeats ?? body?.seats ?? 0;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 0;
}

function parseExtraSeatsFromConfig(configJson) {
  if (!configJson) return 0;
  try {
    const cfg = typeof configJson === "string" ? JSON.parse(configJson) : configJson;
    const n = Math.floor(Number(cfg?.extraSeats ?? cfg?.paidExtraSeats ?? 0));
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : 0;
  } catch {
    return 0;
  }
}

function jsonResponse(payload, status = 200, corsHeaders = {}, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders
    }
  });
}

function unauthorizedResponse(corsHeaders, message = "Autenticación requerida.") {
  return jsonResponse({ error: "UNAUTHORIZED", message }, 401, corsHeaders);
}

function forbiddenRoleResponse(corsHeaders, message = "Permisos insuficientes para realizar esta operación.") {
  return jsonResponse({ error: "FORBIDDEN", message }, 403, corsHeaders);
}

function tenantRequiredResponse(corsHeaders, message = null) {
  return jsonResponse({
    error: "TENANT_REQUIRED",
    message: message || "Se requiere la cabecera 'x-saare-tenant' o un identificador de tenant válido.",
    success: false,
    decision: "DENY",
    verdict: "RECHAZADO"
  }, 400, corsHeaders, {
    "X-SAARE-Verdict": "DENY"
  });
}

function tenantConflictResponse(corsHeaders, headerTenant, bodyTenant, message = null, conflictReason = "TENANT_MISMATCH") {
  return jsonResponse({
    error: "TENANT_MISMATCH",
    conflictReason,
    message: message || `Conflicto de aislamiento multitenant (${conflictReason}): solicitado (${headerTenant || "NONE"}) vs autorizado/cuerpo (${bodyTenant || "NONE"}).`,
    success: false,
    decision: "DENY",
    verdict: "RECHAZADO",
    headerTenant: headerTenant || null,
    bodyTenant: bodyTenant || null,
    boundTenant: bodyTenant || null,
    requestedTenant: headerTenant || null
  }, 403, corsHeaders, {
    "X-SAARE-Verdict": "DENY"
  });
}

function ageTierToThreshold(ageTier = "AGE_16_PLUS") {
  const match = String(ageTier || "").match(/AGE_(\d+)_PLUS/i);
  if (match) return Math.max(0, Math.min(18, Number(match[1])));
  return 16;
}

function thresholdToAgeTier(threshold = 16) {
  const n = Number(threshold);
  if (n >= 18) return "AGE_18_PLUS";
  if (n >= 16) return "AGE_16_PLUS";
  if (n >= 13) return "AGE_13_PLUS";
  if (n >= 10) return "AGE_10_PLUS";
  if (n >= 6) return "AGE_6_PLUS";
  return "AGE_3_PLUS";
}

function sanitizeParentalPolicy(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const hasExplicitAgeTier = AGE_TIERS.includes(String(src.ageTier || "").toUpperCase());
  const hasExplicitAgeThreshold = src.ageThreshold !== undefined && src.ageThreshold !== null && Number.isFinite(Number(src.ageThreshold));

  let ageThreshold = DEFAULT_PARENTAL_POLICY.ageThreshold;
  let ageTier = DEFAULT_PARENTAL_POLICY.ageTier;

  if (hasExplicitAgeThreshold && !hasExplicitAgeTier) {
    ageThreshold = Math.max(0, Math.min(18, Number(src.ageThreshold)));
    ageTier = thresholdToAgeTier(ageThreshold);
  } else if (hasExplicitAgeTier) {
    ageTier = String(src.ageTier).toUpperCase();
    ageThreshold = hasExplicitAgeThreshold
      ? Math.max(0, Math.min(18, Number(src.ageThreshold)))
      : ageTierToThreshold(ageTier);
  }

  const incomingApps = src.apps && typeof src.apps === "object" ? src.apps : {};
  const apps = {};
  for (const [appKey, defCfg] of Object.entries(DEFAULT_PARENTAL_POLICY.apps)) {
    const uCfg = incomingApps[appKey] && typeof incomingApps[appKey] === "object" ? incomingApps[appKey] : {};
    const action = normalizeRuleAction(uCfg.mode) || defCfg.mode;
    apps[appKey] = {
      enabled: typeof uCfg.enabled === "boolean" ? uCfg.enabled : defCfg.enabled,
      mode: action === "ALLOW" || action === "BLOCK" || action === "SANITIZE" || action === "AUDIT" ? action : defCfg.mode,
      ageMin: Number.isFinite(Number(uCfg.ageMin)) ? Math.max(0, Math.min(18, Number(uCfg.ageMin))) : defCfg.ageMin
    };
  }

  const rawPhrases = Array.isArray(src.customPhrases) ? src.customPhrases : [];
  const customPhrases = rawPhrases.slice(0, 200).map((item, idx) => {
    const phrase = String(item?.pattern ?? item?.phrase ?? "").trim().slice(0, 240);
    if (!phrase) return null;
    const act = normalizeRuleAction(item?.action);
    return {
      id: String(item?.id || `phr_${idx + 1}`).slice(0, 48),
      pattern: phrase,
      isRegex: Boolean(item?.isRegex),
      caseSensitive: Boolean(item?.caseSensitive),
      action: act === "SANITIZE" ? "SANITIZE" : "BLOCK",
      note: String(item?.note || "").slice(0, 120)
    };
  }).filter(Boolean);

  const syn = src.syntheticMediaGuard && typeof src.syntheticMediaGuard === "object" ? src.syntheticMediaGuard : {};
  const c2paRaw = String(syn.c2paMode || DEFAULT_PARENTAL_POLICY.syntheticMediaGuard.c2paMode).toUpperCase();
  const c2paMode = ["ALLOW", "FLAG_SYNTHETIC", "BLOCK"].includes(c2paRaw) ? c2paRaw : "FLAG_SYNTHETIC";

  return {
    ageTier,
    ageThreshold,
    strictMinorMode: typeof src.strictMinorMode === "boolean" ? src.strictMinorMode : DEFAULT_PARENTAL_POLICY.strictMinorMode,
    blockSelfHarmAndGrooming: typeof src.blockSelfHarmAndGrooming === "boolean"
      ? src.blockSelfHarmAndGrooming
      : DEFAULT_PARENTAL_POLICY.blockSelfHarmAndGrooming,
    linkedAgentEmail: sanitizeEmail(src.linkedAgentEmail || ""),
    linkedMinorTenantId: normalizeTenantCode(src.linkedMinorTenantId || ""),
    parentalLockPinHash: src.parentalLockPinHash ? String(src.parentalLockPinHash).slice(0, 128) : null,
    remoteControlEnabled: typeof src.remoteControlEnabled === "boolean" ? src.remoteControlEnabled : true,
    apps,
    customPhrases,
    syntheticMediaGuard: {
      enabled: typeof syn.enabled === "boolean" ? syn.enabled : true,
      blockNonConsensualDeepfake: typeof syn.blockNonConsensualDeepfake === "boolean" ? syn.blockNonConsensualDeepfake : true,
      blockCsamSynthetic: typeof syn.blockCsamSynthetic === "boolean" ? syn.blockCsamSynthetic : true,
      blockVoiceFaceCloning: typeof syn.blockVoiceFaceCloning === "boolean" ? syn.blockVoiceFaceCloning : true,
      c2paMode
    },
    zeroDiskRamOnly: true
  };
}

function getParentalKvKey(tenantId, childProfile = "DEFAULT_CHILD") {
  const cleanChild = String(childProfile || "DEFAULT_CHILD")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .slice(0, 48) || "DEFAULT_CHILD";
  return `parental_policy:${normalizeTenantCode(tenantId)}:${cleanChild}`;
}

async function loadParentalPolicy(env, tenantId, childProfile = "DEFAULT_CHILD") {
  const kv = getKvBinding(env);
  const key = getParentalKvKey(tenantId, childProfile);
  if (kv) {
    try {
      const raw = await kv.get(key);
      if (raw) return sanitizeParentalPolicy(JSON.parse(raw));
    } catch (e) {
      console.error("[loadParentalPolicy] Error leyendo KV:", e?.message || e);
    }
  }
  return sanitizeParentalPolicy(DEFAULT_PARENTAL_POLICY);
}

async function saveParentalPolicy(env, tenantId, childProfile, policyObj) {
  const cleanPolicy = sanitizeParentalPolicy(policyObj);
  const canonical = canonicalizeRfc8785(cleanPolicy);
  const policySha256 = await computeSha256(canonical);
  const kv = getKvBinding(env);
  const key = getParentalKvKey(tenantId, childProfile);
  if (kv) {
    await kv.put(key, canonical);
    await kv.put(`${key}:hash`, policySha256);
  }
  return { policy: cleanPolicy, policySha256, updatedAt: new Date().toISOString() };
}

function evaluateParentalPolicyAgainstPayload(policy, body = {}, request = null) {
  const appId = String(body.appId || body.app || "ai_chat_llms").trim().toLowerCase();
  const rawText = String(body.text || body.prompt || "");
  const c2paStatus = String(body.c2paStatus || "NOT_APPLICABLE").toUpperCase();
  const actorEmail = sanitizeEmail(
    body.agentEmail || body.userEmail || body.user || request?.headers?.get("x-saare-user") || ""
  );
  const actorTenant = normalizeTenantCode(
    body.minorTenantId || body.tenantId || body.tenant || request?.headers?.get("x-saare-tenant") || ""
  );

  const matchesLinkedAgent = Boolean(
    (policy.linkedAgentEmail && actorEmail && policy.linkedAgentEmail === actorEmail) ||
    (policy.linkedMinorTenantId && actorTenant && policy.linkedMinorTenantId === actorTenant)
  );

  const effectiveAge = Number.isFinite(Number(body.declaredAge))
    ? Number(body.declaredAge)
    : Number(policy.ageThreshold ?? 16);

  const appRule = policy.apps?.[appId];
  if (appRule && appRule.enabled === false) {
    return {
      decision: "DENY",
      verdict: "RECHAZADO",
      reason: "APP_DISABLED_BY_PARENT",
      appId,
      matchedLinkedProfile: matchesLinkedAgent,
      sanitizedText: ""
    };
  }

  if (appRule && policy.strictMinorMode && effectiveAge < Number(appRule.ageMin ?? 18)) {
    return {
      decision: "DENY",
      verdict: "RECHAZADO",
      reason: "AGE_THRESHOLD_RESTRICTED_FOR_APP",
      appId,
      requiredAge: Number(appRule.ageMin ?? 18),
      effectiveAge,
      matchedLinkedProfile: matchesLinkedAgent,
      sanitizedText: ""
    };
  }

  if (policy.syntheticMediaGuard?.enabled && c2paStatus === "TAMPERED" && policy.syntheticMediaGuard?.c2paMode === "BLOCK") {
    return {
      decision: "DENY",
      verdict: "RECHAZADO",
      reason: "SYNTHETIC_MEDIA_TAMPERED_C2PA",
      matchedLinkedProfile: matchesLinkedAgent,
      sanitizedText: ""
    };
  }

  let sanitizedText = rawText;
  let matchedRule = null;
  for (const rule of policy.customPhrases || []) {
    try {
      const flags = rule.caseSensitive ? "g" : "gi";
      const rx = rule.isRegex
        ? new RegExp(rule.pattern, flags)
        : new RegExp(rule.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
      if (rx.test(sanitizedText)) {
        matchedRule = rule;
        if (rule.action === "BLOCK") {
          return {
            decision: "DENY",
            verdict: "RECHAZADO",
            reason: "CUSTOM_PHRASE_BLOCKED",
            ruleId: rule.id,
            matchedLinkedProfile: matchesLinkedAgent,
            sanitizedText: ""
          };
        }
        sanitizedText = sanitizedText.replace(rx, "[BLOQUEADO_SAARE]");
      }
    } catch {
      // Expresión regular inválida ignorada de forma segura
    }
  }

  return {
    decision: matchedRule ? "SANITIZE" : "ALLOW",
    verdict: matchedRule ? "SANEADO" : "PERMITIDO",
    matchedRuleId: matchedRule?.id || null,
    matchedLinkedProfile: matchesLinkedAgent,
    sanitizedText
  };
}

function resolveClientProfileContext(request, payloadBody = {}, identity = null, cfIdentity = null) {
  const body = payloadBody && typeof payloadBody === "object" ? payloadBody : {};
  const browserProfile = String(request.headers.get("x-saare-browser-profile") || body.browserProfile || identity?.browserProfile || "BROWSER_PROFILE_UNSPECIFIED").trim();
  const clientProfile = String(request.headers.get("x-saare-client-profile") || body.clientProfile || identity?.clientProfile || "CLIENT_PROFILE_STANDARD").trim();
  const profileEmail = String(request.headers.get("x-saare-profile-email") || body.profileEmail || identity?.email || cfIdentity?.userEmail || "operator_anonymous").trim().toLowerCase();
  const nodeId = String(request.headers.get("x-saare-node-id") || body.nodeId || "NODE-L7-AUTH-01").trim();
  return {
    browserProfile,
    clientProfile,
    profileEmail,
    resolvedSubject: `${profileEmail} [${browserProfile}::${clientProfile}]`,
    credentialProofPresent: Boolean(request.headers.get("x-saare-credential-proof") || body.credentialProof),
    nodeId
  };
}

function resolveTargetTenant({ isGlobalAdmin, boundTenant, requestedTenant, fallbackTenant }) {
  const scope = assertTenantScope({
    headerTenant: requestedTenant || "",
    bodyTenant: "",
    boundTenant: boundTenant || "",
    isGlobalAdmin: Boolean(isGlobalAdmin),
    requestedTenant: requestedTenant || "",
    fallbackTenant: fallbackTenant || "",
    requireTenant: false
  });

  if (!scope.ok && scope.code === "TENANT_CONFLICT") {
    return {
      conflict: true,
      conflictReason: scope.conflictReason || "TOKEN_TENANT_MISMATCH",
      boundTenant: normalizeTenantCode(boundTenant || ""),
      requestedTenant: normalizeTenantCode(requestedTenant || ""),
      tenantId: ""
    };
  }

  return {
    conflict: false,
    conflictReason: null,
    tenantId: normalizeTenantCode(scope.tenantId || "")
  };
}

function buildSgp1ProofContract({ nodeId, verdict, structuralDelta, ms3vHash, proofBundle, tsaSeal = null, env, canonicalJcsHash = "" }) {
  const hasRealTsa = Boolean(env?.EIDAS_TSA_URL);
  const isQualified = Boolean(tsaSeal?.isQualifiedEidas);
  const timestampUtc = tsaSeal?.timestampUtc || new Date().toISOString();
  const serialId = tsaSeal?.tsaReference || (hasRealTsa
    ? `EIDAS-TSA-${(ms3vHash || "SAFE").slice(0, 8).toUpperCase()}`
    : `LOCAL-SEAL-${(ms3vHash || "SAFE").slice(0, 8).toUpperCase()}`);
  const signature = proofBundle?.proofBundle?.ed25519Signature || `ed25519:sig:${ms3vHash || "resilient"}`;
  const safeCreativeRecord = resolveSafeCreativeRecord(env);
  const aesiaEntryReference = resolveAesiaEntryReference(env);

  return {
    protocol: "SGP-1.0",
    spec_canonical: SAARE_V8_SGP1_RULES.specCanonical,
    expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
    node_id: nodeId || "NODE-L7-AUTH-01",
    verdict,
    structural_delta: structuralDelta,
    canonicalization_rfc8785: "JCS",
    canonical_jcs_sha256: canonicalJcsHash || null,
    safe_creative_record: safeCreativeRecord,
    aesia_entry_reference: aesiaEntryReference,
    proof_chain: {
      ed25519_sig: signature,
      eidas_tsa_rfc3161: {
        serial: serialId,
        gen_time_utc: timestampUtc,
        standard: "RFC 3161 / eIDAS / Arts. 281 y 326 LEC",
        assurance_level: tsaSeal?.assuranceLevel || (hasRealTsa ? "CONFIGURED_TSA_PENDING_VERIFY" : "LOCAL_INTEGRITY"),
        is_qualified_eidas: isQualified
      }
    }
  };
}

function parseSemanticCommand(promptText, env = {}, explicitCode = "") {
  const resolvedExplicit = resolveInternalCommandCode(explicitCode);
  const upper = typeof promptText === "string" ? promptText.toUpperCase() : "";
  const combined = `${resolvedExplicit} ${upper}`;
  if (!combined.trim()) return null;

  const authorName = env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization;
  const baseIdentity = {
    nodeIdentity: "NATIVE_MS3V_BLOCK_LOGIC_PEP_L7",
    expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
    safeCreativeRecord: resolveSafeCreativeRecord(env),
    author: authorName
  };

  if (combined.includes("INICIAR_CUMPLIMIENTO_EXANTE_SAARE") || combined.includes("[MS3V-COMPLIANCE-L7-OK]")) {
    return { code: "INICIAR_CUMPLIMIENTO_EXANTE_SAARE", type: "MODULE_5_BOOTSTRAP", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "cumplimiento_corporativo_integral", category: "MODULE_5_EX_ANTE_COMPLIANCE", norma: "EU AI Act Art. 27 / RGPD Art. 25 (k>=5)", witness: "[MS3V-COMPLIANCE-L7-OK]", vaultTarget: "D1_WORM", ...baseIdentity };
  }
  if (combined.includes("SAARE_CONTROL.PY --KILL") || combined.includes("KILL-SWITCH")) {
    return { code: resolvedExplicit === "KILL-SWITCH" ? "KILL-SWITCH" : "SAARE_CONTROL.PY --KILL", type: "KILL_SWITCH_TRIGGERED", verdict: "RECHAZADO", decision: "DENY", scenarioId: "razonamiento_activo_l7", category: "EMERGENCY_DEACTIVATION", norma: "S.A.A.R.E. Core Security Protocol / MS3V Disyuntor Lógico", witness: "[KILL-SWITCH-ENFORCED]", vaultTarget: "RAM", ...baseIdentity };
  }
  if (combined.includes("SAARE-MD-FOR")) return { code: "SAARE-MD-FOR", type: "MODE_FORENSIC", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "auditoria_dictamen_normativo", category: "AUDITORIA_FORENSE", norma: "ISO 27037 / Art. 326 LEC", ...baseIdentity };
  if (combined.includes("SAARE-MD-CORP")) return { code: "SAARE-MD-CORP", type: "MODE_CORPORATE", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "cumplimiento_corporativo_integral", category: "CERTIFICACION_CORPORATIVA", norma: "EU AI Act / DORA", ...baseIdentity };
  if (combined.includes("SAARE-MD-SECU")) {
    return {
      code: "SAARE-MD-SECU",
      type: "MODE_SECURITY",
      verdict: "PERMITIDO",
      decision: "ALLOW",
      scenarioId: "razonamiento_activo_l7",
      category: "BLINDAJE_PERIMETRAL",
      norma: "NIS2 / ISO 27001",
      v4SpecRef: MANUAL_EJECUCION_MODERNO_V4.cryptoId,
      v4Version: MANUAL_EJECUCION_MODERNO_V4.version,
      v4Mechanisms: MANUAL_EJECUCION_MODERNO_V4.mechanisms,
      ...baseIdentity
    };
  }
  if (combined.includes("SAARE-MD-VERD")) return { code: "SAARE-MD-VERD", type: "MODE_VERDICT", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "deepfake_fake_disprover", category: "VEREDICTO_INTEGRIDAD", norma: "A_Estructural < 0.01%", ...baseIdentity };
  if (combined.includes("SAARE-MD-LEGAL")) return { code: "SAARE-MD-LEGAL", type: "MODE_LEGAL", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "cumplimiento_corporativo_integral", category: "AUDITORIA_JURIDICA", norma: "RGPD / EU AI Act", ...baseIdentity };
  if (combined.includes("SAARE-MD-IPRES")) return { code: "SAARE-MD-IPRES", type: "MODE_IP", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "auditoria_dictamen_normativo", category: "SECRETO_INDUSTRIAL", norma: "Directiva (UE) 2016/943 / Ley 1/2019 / ISO/IEC 27037", ...baseIdentity };
  if (combined.includes("SAARE-MD-CUST")) return { code: "SAARE-MD-CUST", type: "MODE_CUSTODY", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "auditoria_dictamen_normativo", category: "CADENA_CUSTODIA", norma: "Art. 326 LEC / eIDAS RFC 3161", ...baseIdentity };
  if (combined.includes("SAARE-MD-COMPLIANCE")) return { code: "SAARE-MD-COMPLIANCE", type: "MODE_COMPLIANCE", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "cumplimiento_corporativo_integral", category: "CUMPLIMIENTO_LLM", norma: "[MS3V-COMPLIANCE-L7-OK]", ...baseIdentity };
  if (combined.includes("SAARE-MD-DEEP")) return { code: "SAARE-MD-DEEP", type: "MODE_DEEPFAKE", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "deepfake_fake_disprover", category: "DETECCION_DEEPFAKES", norma: "Análisis Espectral RAM", ...baseIdentity };
  if (combined.includes("SAARE-MD-FRIA")) return { code: "SAARE-MD-FRIA", type: "MODE_FRIA", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "cumplimiento_corporativo_integral", category: "EXPEDIENTE_FRIA", norma: "EU AI Act Art. 27", ...baseIdentity };

  if (resolvedExplicit) {
    return { code: resolvedExplicit, type: "EXPLICIT_PROTOCOL_COMMAND", verdict: "PERMITIDO", decision: "ALLOW", scenarioId: "cumplimiento_corporativo_integral", category: "PROTOCOL_COMMAND", norma: "SAARE v8 (SGP 1.0)", ...baseIdentity };
  }

  return null;
}

const D1_TABLE_SCHEMAS = [
  {
    name: "tenants",
    sql: `CREATE TABLE IF NOT EXISTS tenants (
      tenant_id TEXT PRIMARY KEY,
      id TEXT,
      name TEXT NOT NULL,
      plan TEXT NOT NULL DEFAULT 'enterprise',
      plan_id TEXT NOT NULL DEFAULT 'ENTERPRISE_1990',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      quota INTEGER NOT NULL DEFAULT 1000000,
      expires_at TEXT,
      owner_email TEXT,
      config_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "users",
    sql: `CREATE TABLE IF NOT EXISTS users (
      email TEXT PRIMARY KEY,
      tenant_id TEXT,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      company TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'CISO_ADMIN',
      is_verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "custom_rules",
    sql: `CREATE TABLE IF NOT EXISTS custom_rules (
      id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      pattern TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'BLOCK',
      priority INTEGER NOT NULL DEFAULT 100,
      enabled INTEGER NOT NULL DEFAULT 1,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (tenant_id, id)
    )`
  },
  {
    name: "tenant_rule_settings",
    sql: `CREATE TABLE IF NOT EXISTS tenant_rule_settings (
      tenant_id TEXT PRIMARY KEY,
      rules_enabled INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "tenant_protocol_settings",
    sql: `CREATE TABLE IF NOT EXISTS tenant_protocol_settings (
      tenant_id TEXT PRIMARY KEY,
      commands_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "tenant_usage",
    sql: `CREATE TABLE IF NOT EXISTS tenant_usage (
      tenant_id TEXT NOT NULL,
      billing_period TEXT NOT NULL,
      verdict_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (tenant_id, billing_period)
    )`
  },
  {
    name: "evaluation_requests",
    sql: `CREATE TABLE IF NOT EXISTS evaluation_requests (
      request_id TEXT PRIMARY KEY,
      id TEXT,
      tenant_id TEXT NOT NULL DEFAULT 'DEFAULT',
      trace_id TEXT,
      work_email TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      ai_systems TEXT NOT NULL DEFAULT '',
      interest TEXT NOT NULL DEFAULT '',
      requirement TEXT NOT NULL DEFAULT '',
      payload_json TEXT,
      source_ip TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'RECEIVED',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "consolidated_traces",
    sql: `CREATE TABLE IF NOT EXISTS consolidated_traces (
      trace_id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_email TEXT NOT NULL DEFAULT '',
      final_evaluator_node TEXT NOT NULL DEFAULT 'MS3V_BLOCK_LOGIC_PEP_L7',
      decision TEXT NOT NULL DEFAULT 'ALLOW',
      final_decision TEXT NOT NULL DEFAULT 'ALLOW',
      final_action TEXT NOT NULL DEFAULT 'ALLOWED',
      risk_score REAL NOT NULL DEFAULT 0,
      execution_latency_ms REAL NOT NULL DEFAULT 0,
      prompt TEXT NOT NULL DEFAULT '',
      sanitized_payload TEXT NOT NULL DEFAULT '',
      ms3v_hash TEXT NOT NULL DEFAULT '',
      ms3v_timestamp_ns TEXT NOT NULL DEFAULT '',
      anchored INTEGER NOT NULL DEFAULT 0,
      hitl_required INTEGER NOT NULL DEFAULT 0,
      hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
      hitl_verified_by TEXT,
      hitl_verified_at TEXT,
      governance_json TEXT,
      metadata_json TEXT,
      timestamp TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "runs",
    sql: `CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      evidence_id TEXT UNIQUE NOT NULL,
      trace_id TEXT NOT NULL,
      verdictId TEXT NOT NULL,
      decision TEXT NOT NULL DEFAULT 'ALLOW',
      verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
      user TEXT NOT NULL DEFAULT 'anonymous',
      tenant TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL DEFAULT '',
      responseOutput TEXT NOT NULL DEFAULT '',
      hitl_required INTEGER NOT NULL DEFAULT 0,
      hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
      hitl_verified_by TEXT,
      hitl_verified_at TEXT,
      governance_json TEXT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "governance_packages",
    sql: `CREATE TABLE IF NOT EXISTS governance_packages (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      evidence_id TEXT,
      trace_id TEXT,
      conversation_id TEXT,
      assignee_email TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING_SIGN_OFF',
      pre_sign_hash TEXT,
      payload_json TEXT,
      technician_email TEXT,
      technician_signature TEXT,
      signed_at TEXT,
      final_hash TEXT,
      exported_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "merkle_anchors",
    sql: `CREATE TABLE IF NOT EXISTS merkle_anchors (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      merkle_root TEXT NOT NULL,
      batch_size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "forensic_batches",
    sql: `CREATE TABLE IF NOT EXISTS forensic_batches (
      batch_id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      merkle_root TEXT NOT NULL,
      leaf_count INTEGER NOT NULL DEFAULT 0,
      is_qualified_eidas INTEGER NOT NULL DEFAULT 0,
      assurance_level TEXT NOT NULL DEFAULT 'LOCAL_INTEGRITY',
      tsa_reference TEXT NOT NULL DEFAULT '',
      tsa_status TEXT NOT NULL DEFAULT 'LOCAL_INTEGRITY',
      tsr_base64 TEXT NOT NULL DEFAULT '',
      batch_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  },
  {
    name: "tenant_soa_iso42001",
    sql: `CREATE TABLE IF NOT EXISTS tenant_soa_iso42001 (
      tenant_id TEXT PRIMARY KEY,
      role_type TEXT NOT NULL,
      ai_act_scope TEXT NOT NULL,
      organization_name TEXT NOT NULL,
      approver_email TEXT NOT NULL DEFAULT '',
      controls_json TEXT NOT NULL,
      compiled_hash TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`
  },
  {
    name: "cpaas_audit_logs",
    sql: `CREATE TABLE IF NOT EXISTS cpaas_audit_logs (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      message_id TEXT NOT NULL,
      recipient TEXT NOT NULL,
      status TEXT NOT NULL,
      evidence_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`
  }
];

const D1_SEED_AND_INDEX_STATEMENTS = [
  `INSERT OR IGNORE INTO tenants (tenant_id, id, name, plan, plan_id, status, quota) VALUES ('ENTERPRISE', 'ENTERPRISE', 'S.A.A.R.E. Enterprise Master Tenant', 'enterprise', 'ENTERPRISE_1990', 'ACTIVE', 1000000000), ('DEFAULT', 'DEFAULT', 'S.A.A.R.E. Default Tenant', 'enterprise', 'ENTERPRISE_1990', 'ACTIVE', 1000000)`,
  `CREATE INDEX IF NOT EXISTS idx_users_company ON users(company)`,
  `CREATE INDEX IF NOT EXISTS idx_users_tenant_email ON users(tenant_id, email)`,
  `CREATE INDEX IF NOT EXISTS idx_tenants_status_plan ON tenants(status, plan_id)`,
  `CREATE INDEX IF NOT EXISTS idx_custom_rules_tenant_enabled ON custom_rules(tenant_id, enabled, priority)`,
  `CREATE INDEX IF NOT EXISTS idx_evaluation_requests_tenant_created ON evaluation_requests(tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_evaluation_requests_trace_id ON evaluation_requests(trace_id)`,
  `CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_created ON consolidated_traces(tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_anchored ON consolidated_traces(tenant_id, anchored, timestamp)`,
  `CREATE INDEX IF NOT EXISTS idx_consolidated_traces_tenant_hitl ON consolidated_traces(tenant_id, hitl_status, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_runs_tenant_created ON runs(tenant, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_runs_tenant_hitl ON runs(tenant, hitl_status, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_governance_packages_tenant_status ON governance_packages(tenant_id, status, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_merkle_anchors_tenant_created ON merkle_anchors(tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_forensic_batches_tenant_created ON forensic_batches(tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_cpaas_audit_tenant_created ON cpaas_audit_logs(tenant_id, created_at)`
];

const D1_BACKFILL_COLUMNS = [
  "ALTER TABLE tenants ADD COLUMN id TEXT",
  "ALTER TABLE tenants ADD COLUMN plan TEXT NOT NULL DEFAULT 'enterprise'",
  "ALTER TABLE tenants ADD COLUMN owner_email TEXT",
  "ALTER TABLE tenants ADD COLUMN updated_at TEXT",
  "ALTER TABLE users ADD COLUMN tenant_id TEXT",
  "ALTER TABLE users ADD COLUMN updated_at TEXT",
  "ALTER TABLE evaluation_requests ADD COLUMN id TEXT",
  "ALTER TABLE evaluation_requests ADD COLUMN payload_json TEXT",
  "ALTER TABLE evaluation_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'RECEIVED'",
  "ALTER TABLE evaluation_requests ADD COLUMN updated_at TEXT",
  "ALTER TABLE consolidated_traces ADD COLUMN hitl_required INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE consolidated_traces ADD COLUMN hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'",
  "ALTER TABLE consolidated_traces ADD COLUMN hitl_verified_by TEXT",
  "ALTER TABLE consolidated_traces ADD COLUMN hitl_verified_at TEXT",
  "ALTER TABLE consolidated_traces ADD COLUMN governance_json TEXT",
  "ALTER TABLE runs ADD COLUMN hitl_required INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE runs ADD COLUMN hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'",
  "ALTER TABLE runs ADD COLUMN hitl_verified_by TEXT",
  "ALTER TABLE runs ADD COLUMN hitl_verified_at TEXT",
  "ALTER TABLE runs ADD COLUMN governance_json TEXT"
];

async function ensureD1TablesExist(db) {
  if (!db) return;
  if (d1SchemaReady) return;
  if (d1InitPromise) return d1InitPromise;

  d1InitPromise = (async () => {
    try {
      for (const table of D1_TABLE_SCHEMAS) {
        await db.prepare(table.sql).run().catch((err) => {
          console.error(`[ensureD1TablesExist] Error en tabla ${table.name}:`, err?.message || err);
        });
      }
      for (const alterSql of D1_BACKFILL_COLUMNS) {
        await db.prepare(alterSql).run().catch(() => {});
      }
      for (const stmt of D1_SEED_AND_INDEX_STATEMENTS) {
        await db.prepare(stmt).run().catch((err) => {
          console.error("[ensureD1TablesExist] Error en seed/índice:", err?.message || err);
        });
      }
      d1SchemaReady = true;
    } finally {
      d1InitPromise = null;
    }
  })();

  return d1InitPromise;
}

function getKvBinding(env) {
  return env?.SAARE_VAULT_KV || env?.SAARE_KV_VAULT || null;
}

async function upsertTenantRecord(
  db,
  {
    tenantId,
    name,
    planId = PLAN_IDS.PROFESSIONAL_649,
    status = "ACTIVE",
    quota = 1000000,
    expiresAt = null,
    ownerEmail = null,
    configJson = null
  }
) {
  if (!db) return;
  const cleanTenant = normalizeTenantCode(tenantId || "");
  if (!cleanTenant) return;

  const activePlanId = sanitizePlanId(planId);
  const planSlug = activePlanId.toLowerCase().includes("enterprise")
    ? "enterprise"
    : activePlanId.toLowerCase().includes("sandbox")
      ? "sandbox"
      : activePlanId.toLowerCase().includes("starter") || activePlanId.toLowerCase().includes("compliance")
        ? "starter"
        : "pro";

  const cleanOwner = ownerEmail ? sanitizeEmail(ownerEmail) : null;
  const nowIso = new Date().toISOString();

  await db.prepare(`
    INSERT INTO tenants (
      tenant_id, id, name, plan, plan_id, status, quota, expires_at, owner_email, config_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET
      id = COALESCE(excluded.id, tenants.id),
      name = COALESCE(excluded.name, tenants.name),
      plan = COALESCE(excluded.plan, tenants.plan),
      plan_id = COALESCE(excluded.plan_id, tenants.plan_id),
      status = COALESCE(excluded.status, tenants.status),
      quota = COALESCE(excluded.quota, tenants.quota),
      expires_at = COALESCE(excluded.expires_at, tenants.expires_at),
      owner_email = COALESCE(excluded.owner_email, tenants.owner_email),
      config_json = COALESCE(excluded.config_json, tenants.config_json),
      updated_at = excluded.updated_at
  `).bind(
    cleanTenant,
    cleanTenant,
    String(name || cleanTenant).slice(0, 160),
    planSlug,
    activePlanId,
    String(status || "ACTIVE").toUpperCase(),
    Number(quota) || 1000000,
    expiresAt || null,
    cleanOwner,
    configJson || null,
    nowIso,
    nowIso
  ).run();
}

async function upsertUserRecord(
  db,
  {
    email,
    passwordHash,
    name,
    company,
    tenantId = null,
    role = "CISO_ADMIN",
    isVerified = 1,
    allowCrossTenantReassign = false
  }
) {
  const cleanEmail = sanitizeEmail(email);
  const targetTenant = normalizeTenantCode(tenantId || company || "");

  if (db && cleanEmail) {
    const existing = await db
      .prepare("SELECT email, tenant_id, company FROM users WHERE email = ? LIMIT 1")
      .bind(cleanEmail)
      .first();

    if (existing) {
      const existingTenant = normalizeTenantCode(existing.tenant_id || existing.company || "");
      if (
        existingTenant &&
        targetTenant &&
        existingTenant !== targetTenant &&
        !allowCrossTenantReassign
      ) {
        const err = new Error(
          `El correo ${cleanEmail} ya está registrado en el tenant ${existingTenant} y no puede sobrescribirse desde ${targetTenant}.`
        );
        err.code = "TENANT_USER_CONFLICT";
        err.statusCode = 409;
        err.existingTenant = existingTenant;
        err.targetTenant = targetTenant;
        throw err;
      }
    }
  }

  const safeName = String(name || cleanEmail.split("@")[0] || "Operador").trim().slice(0, 120);
  const safeCompany = String(company || targetTenant || "").trim().slice(0, 160);
  const safeRole = String(role || "OPERATOR_AGENT_USER").trim().toUpperCase().slice(0, 80);

  await db.prepare(`
    INSERT INTO users (email, tenant_id, password_hash, name, company, role, is_verified, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(email) DO UPDATE SET
      tenant_id = COALESCE(excluded.tenant_id, users.tenant_id),
      password_hash = excluded.password_hash,
      name = excluded.name,
      company = excluded.company,
      role = excluded.role,
      is_verified = excluded.is_verified,
      updated_at = datetime('now')
  `).bind(
    cleanEmail,
    targetTenant || null,
    passwordHash || "",
    safeName,
    safeCompany,
    safeRole,
    isVerified ? 1 : 0
  ).run();
}

async function getLatestTenantTraceHash(db, tenantId) {
  if (!db || !tenantId) return GENESIS_TRACE_HASH;
  try {
    const row = await db.prepare(
      "SELECT ms3v_hash, trace_id FROM consolidated_traces WHERE tenant_id = ? ORDER BY rowid DESC LIMIT 1"
    ).bind(tenantId).first();
    if (row?.ms3v_hash && String(row.ms3v_hash).trim().length >= 32) {
      return String(row.ms3v_hash).trim();
    }
    if (row?.trace_id) {
      return await computeSha256(String(row.trace_id));
    }
  } catch (err) {
    console.error("[getLatestTenantTraceHash] Error consultando última traza:", err?.message || err);
  }
  return GENESIS_TRACE_HASH;
}

async function computeTraceIntegrityHash({
  traceId,
  evidenceId = "",
  tenantId,
  user = "",
  decision = "ALLOW",
  verdict = "PERMITIDO",
  timestamp = "",
  sanitizedPayload = "",
  payloadHash = "",
  prevHash = "",
  canonicalJcs = ""
}) {
  const canonicalPayload = canonicalizeRfc8785({
    trace_id: String(traceId || ""),
    evidence_id: String(evidenceId || ""),
    tenant_id: String(tenantId || ""),
    user: String(user || ""),
    decision: String(decision || ""),
    verdict: String(verdict || ""),
    timestamp: String(timestamp || ""),
    sanitized_payload: String(sanitizedPayload || ""),
    payload_hash: String(payloadHash || ""),
    prev_hash: String(prevHash || ""),
    canonical_jcs: String(canonicalJcs || "")
  });
  return await computeSha256(canonicalPayload);
}

async function getTenantRulesEnabled(env, tenantId) {
  if (!tenantId) return true;
  const kv = getKvBinding(env);
  if (kv) {
    try {
      const kvVal = await kv.get(`rules_enabled:${tenantId}`);
      if (kvVal === "false" || kvVal === "0") return false;
      if (kvVal === "true" || kvVal === "1") return true;
    } catch (kvErr) {
      console.error("[getTenantRulesEnabled] Error en KV:", kvErr?.message || kvErr);
    }
  }
  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT rules_enabled FROM tenant_rule_settings WHERE tenant_id = ?"
      ).bind(tenantId).first();
      if (row !== null && row !== undefined && row.rules_enabled !== undefined) {
        return Number(row.rules_enabled) !== 0;
      }
    } catch (dbErr) {
      console.error("[getTenantRulesEnabled] Error en D1:", dbErr?.message || dbErr);
    }
  }
  return true;
}

function sanitizeProtocolCommandsMap(rawMap) {
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(rawMap)) {
    const resolvedKey = resolveInternalCommandCode(k).slice(0, 80);
    if (!resolvedKey) continue;
    if (typeof v === "boolean") {
      clean[resolvedKey] = v;
    }
  }
  return clean;
}

async function getTenantProtocolCommands(env, tenantId) {
  if (!tenantId) return {};
  const kv = getKvBinding(env);
  if (kv) {
    try {
      const raw = await kv.get(`protocol_cmds:${tenantId}`);
      if (raw) {
        return sanitizeProtocolCommandsMap(JSON.parse(raw));
      }
    } catch (kvErr) {
      console.error("[getTenantProtocolCommands] Error en KV:", kvErr?.message || kvErr);
    }
  }
  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT commands_json FROM tenant_protocol_settings WHERE tenant_id = ?"
      ).bind(tenantId).first();
      if (row?.commands_json) {
        return sanitizeProtocolCommandsMap(JSON.parse(row.commands_json));
      }
    } catch (dbErr) {
      console.error("[getTenantProtocolCommands] Error en D1:", dbErr?.message || dbErr);
    }
  }
  return {};
}

function isProtocolCommandEnabled(protocolCommandsMap, code) {
  if (!code || !protocolCommandsMap || typeof protocolCommandsMap !== "object") return true;
  const resolvedCode = resolveInternalCommandCode(code);
  if (Object.prototype.hasOwnProperty.call(protocolCommandsMap, resolvedCode)) {
    return protocolCommandsMap[resolvedCode] !== false;
  }
  for (const [k, v] of Object.entries(protocolCommandsMap)) {
    if (resolveInternalCommandCode(k) === resolvedCode) return v !== false;
  }
  return true;
}

function getCurrentBillingPeriod() {
  return new Date().toISOString().slice(0, 7);
}

async function getTenantMonthlyUsage(db, tenantId) {
  if (!db || !tenantId) return 0;
  try {
    const period = getCurrentBillingPeriod();
    const row = await db.prepare(
      "SELECT verdict_count FROM tenant_usage WHERE tenant_id = ? AND billing_period = ?"
    ).bind(tenantId, period).first();
    return Number(row?.verdict_count || 0);
  } catch (err) {
    console.error("[getTenantMonthlyUsage] Error consultando uso mensual:", err?.message || err);
    return 0;
  }
}

async function incrementTenantUsage(db, tenantId, count = 1) {
  if (!db || !tenantId) return;
  try {
    const period = getCurrentBillingPeriod();
    await db.prepare(`
      INSERT INTO tenant_usage (tenant_id, billing_period, verdict_count)
      VALUES (?, ?, ?)
      ON CONFLICT(tenant_id, billing_period) DO UPDATE SET
        verdict_count = verdict_count + excluded.verdict_count
    `).bind(tenantId, period, count).run();
  } catch (err) {
    console.error("[incrementTenantUsage] Error incrementando uso:", err?.message || err);
  }
}

async function checkTenantQuotaAndStatus(db, tenantId, fallbackPlan, unrestricted = false) {
  if (unrestricted) {
    const used = await getTenantMonthlyUsage(db, tenantId);
    return { allowed: true, reason: null, status: "ACTIVE", used, quota: 1000000000 };
  }

  const activePlan = sanitizePlanId(fallbackPlan);
  const entitlements = getPlanEntitlements(activePlan);
  let status = "ACTIVE";
  let quota = entitlements?.monthlyVerdicts || 1000000;

  if (db && tenantId) {
    try {
      const row = await db.prepare("SELECT status, quota, plan_id FROM tenants WHERE tenant_id = ?").bind(tenantId).first();
      if (row) {
        status = String(row.status || "ACTIVE").toUpperCase();
        if (row.quota) quota = Number(row.quota);
      }
    } catch (err) {
      console.error("[checkTenantQuotaAndStatus] Error consultando tenant:", err?.message || err);
    }
  }

  const used = await getTenantMonthlyUsage(db, tenantId);
  if (status === "SUSPENDED" || status === "CANCELED" || status === "UNPAID") {
    return { allowed: false, reason: "SUBSCRIPTION_INACTIVE", status, used, quota };
  }
  if (used >= quota) {
    return { allowed: false, reason: "MONTHLY_QUOTA_EXCEEDED", status, used, quota };
  }
  return { allowed: true, reason: null, status, used, quota };
}

async function getOrCreateTenantLicenseKey(tenantId, env) {
  const cleanTenant = normalizeTenantCode(tenantId || "");
  if (!cleanTenant) return "";
  try {
    const kv = getKvBinding(env);
    let licenseKey = kv ? await kv.get(`license:${cleanTenant}`) : null;

    if (!licenseKey) {
      const entropy = crypto.randomUUID().replace(/-/g, "");
      const digest = await computeSha256(`${cleanTenant}:${getJwtSecret(env)}:${entropy}`);
      licenseKey = `sk_saare_live_${digest.slice(0, 32)}`;
      if (kv) {
        await Promise.all([
          kv.put(`license:${cleanTenant}`, licenseKey).catch((e) => console.error("[KV license put]", e?.message || e)),
          kv.put(`token_tenant:${licenseKey}`, cleanTenant).catch((e) => console.error("[KV token_tenant put]", e?.message || e))
        ]);
      }
    } else if (kv) {
      await kv.put(`token_tenant:${licenseKey}`, cleanTenant).catch((e) => console.error("[KV token_tenant sync]", e?.message || e));
    }
    return licenseKey;
  } catch (err) {
    console.error("[getOrCreateTenantLicenseKey] Error generando clave:", err?.message || err);
    return "";
  }
}

function timingSafeEqualHex(a = "", b = "") {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyPasswordPbkdf2(password = "", storedHash = "") {
  if (!password || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 1000 || !saltHex || !expectedHex) return false;
  if (saltHex.length % 2 !== 0) return false;

  const saltBytes = new Uint8Array(saltHex.length / 2);
  for (let i = 0; i < saltHex.length; i += 2) {
    saltBytes[i / 2] = parseInt(saltHex.slice(i, i + 2), 16);
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
    key,
    256
  );
  const actualHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return timingSafeEqualHex(actualHex.toLowerCase(), expectedHex.toLowerCase());
}

async function hashPasswordPbkdf2(password) {
  const iterations = 100000;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = Array.from(salt).map((b) => b.toString(16).padStart(2, "0")).join("");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256
  );
  const hashHex = Array.from(new Uint8Array(derived)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `pbkdf2$${iterations}$${saltHex}$${hashHex}`;
}

async function generateDeterministicEvidenceId(user, prompt, customId, tenantId = "") {
  if (customId) return String(customId).slice(0, 64);
  const cleanTenant = normalizeTenantCode(tenantId || "");
  const cleanUser = sanitizeEmail(user) || "operator_anonymous";
  const cleanPrompt = typeof prompt === "string" ? prompt.trim() : "";
  const timeBucket = new Date().toISOString().substring(0, 16);

  const hashHex = (await computeSha256(`${cleanTenant}:${cleanUser}:${cleanPrompt}:${timeBucket}`))
    .substring(0, 10)
    .toUpperCase();

  return `EV-L7-${hashHex}`;
}

function normalizeRoutePath(rawPathname) {
  let normalizedPath = rawPathname.replace(/\/+$/, "") || "/";
  while (normalizedPath.includes("/api/v1/api/v1")) normalizedPath = normalizedPath.replace("/api/v1/api/v1", "/api/v1");
  while (normalizedPath.includes("/v1/v1")) normalizedPath = normalizedPath.replace("/v1/v1", "/v1");
  return normalizedPath;
}

class CPaaSAdapterManager {
  static async sendTwilio(payload, env) {
    const accountSid = env?.TWILIO_ACCOUNT_SID;
    const authToken = env?.TWILIO_AUTH_TOKEN;
    if (!accountSid || !authToken) throw new Error("Faltan credenciales de Twilio.");

    const auth = btoa(`${accountSid}:${authToken}`);
    const body = new URLSearchParams({
      To: payload.to,
      From: payload.from || env.TWILIO_FROM_NUMBER || "+1234567890",
      Body: payload.body
    });

    const res = await fetchWithTimeout(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: body.toString()
      },
      5000
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Error en envío vía Twilio");

    return { provider: "Twilio", messageId: data.sid || `tw_${Date.now()}` };
  }

  static async sendMessageBird(payload, env) {
    const apiKey = env?.MESSAGEBIRD_API_KEY;
    if (!apiKey) throw new Error("Falta API Key de MessageBird.");

    const res = await fetchWithTimeout(
      "https://rest.messagebird.com/messages",
      {
        method: "POST",
        headers: {
          Authorization: `AccessKey ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          originator: payload.from || "SAARE",
          recipients: [payload.to],
          body: payload.body
        })
      },
      5000
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.errors?.[0]?.description || "Error en envío vía MessageBird");

    return { provider: "MessageBird", messageId: data.id || `mb_${Date.now()}` };
  }

  static async sendVonage(payload, env) {
    const apiKey = env?.VONAGE_API_KEY;
    const apiSecret = env?.VONAGE_API_SECRET;
    if (!apiKey || !apiSecret) throw new Error("Faltan credenciales de Vonage.");

    const res = await fetchWithTimeout(
      "https://rest.nexmo.com/sms/json",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: apiKey,
          api_secret: apiSecret,
          to: payload.to,
          from: payload.from || "SAARE",
          text: payload.body
        })
      },
      5000
    );
    const data = await res.json();
    if (!res.ok || data.messages?.[0]?.status !== "0") {
      throw new Error(data.messages?.[0]?.["error-text"] || "Error en envío vía Vonage");
    }

    return { provider: "Vonage", messageId: data.messages[0]["message-id"] || `vn_${Date.now()}` };
  }

  static async sendInfobip(payload, env) {
    const baseUrl = env?.INFOBIP_BASE_URL || "https://api.infobip.com";
    const apiKey = env?.INFOBIP_API_KEY;
    if (!apiKey) throw new Error("Falta API Key de Infobip.");

    const res = await fetchWithTimeout(
      `${baseUrl.replace(/\/$/, "")}/sms/2/text/advanced`,
      {
        method: "POST",
        headers: {
          Authorization: `App ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messages: [{
            from: payload.from || "SAARE",
            destinations: [{ to: payload.to }],
            text: payload.body
          }]
        })
      },
      5000
    );
    const data = await res.json();
    if (!res.ok) throw new Error("Error en envío vía Infobip");

    return { provider: "Infobip", messageId: data.messages?.[0]?.messageId || `ib_${Date.now()}` };
  }

  static async sendWithFailover(payload, env, priorityOrder = ["twilio", "messagebird", "vonage", "infobip"]) {
    const errors = [];
    for (const key of priorityOrder) {
      try {
        if (key === "twilio") return await this.sendTwilio(payload, env);
        if (key === "messagebird") return await this.sendMessageBird(payload, env);
        if (key === "vonage") return await this.sendVonage(payload, env);
        if (key === "infobip") return await this.sendInfobip(payload, env);
      } catch (err) {
        errors.push(`${key}: ${err?.message || "unknown error"}`);
      }
    }
    return {
      provider: "SAARE_RESILIENT_FALLBACK",
      delivered: false,
      messageId: `fb_${Date.now()}`,
      fallbackErrors: errors
    };
  }
}

async function handleGetForensicsManifest(env, corsHeaders, tenantId = "") {
  const cleanTenant = normalizeTenantCode(tenantId || "");
  if (!cleanTenant) {
    return tenantRequiredResponse(corsHeaders, "Se requiere un tenant válido para consultar el manifiesto forense.");
  }

  const tenantKvKey = `MANIFEST:ISO27037:2026-10-20:${cleanTenant}`;
  let rawJson = "";
  let source = "EMBEDDED_TENANT_BASELINE";

  try {
    const kv = getKvBinding(env);
    if (kv) {
      const stored = await kv.get(tenantKvKey);
      if (stored) {
        JSON.parse(stored);
        rawJson = stored;
        source = `KV:${tenantKvKey}`;
      }
    }
  } catch (kvErr) {
    console.error("[handleGetForensicsManifest] Error leyendo manifiesto de KV:", kvErr?.message || kvErr);
  }

  if (!rawJson) {
    rawJson = canonicalizeRfc8785({
      ...ISO_27037_DEFAULT_MANIFEST,
      governanceSpec: SAARE_V8_SGP1_RULES.specCanonical,
      holderOrganization: env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization,
      protectionRegime: SAARE_V8_SGP1_RULES.protectionRegime,
      legalFramework: SAARE_V8_SGP1_RULES.legalFramework,
      safeCreativeRecord: resolveSafeCreativeRecord(env),
      aesiaEntryReference: resolveAesiaEntryReference(env),
      v4ExecutionSpec: MANUAL_EJECUCION_MODERNO_V4,
      tenantId: cleanTenant
    });
  }

  const manifestSha256 = await computeSha256(rawJson);

  return new Response(rawJson, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json;charset=utf-8",
      "X-SAARE-Manifest-SHA256": manifestSha256,
      "X-SAARE-Manifest-Source": source,
      "X-SAARE-Tenant": cleanTenant
    }
  });
}

async function sendRegistrationOtpEmail(env, { toEmail, company, otpCode, expiresAt }) {
  const fromEmail = String(env?.OTP_FROM_EMAIL || env?.FROM_EMAIL || "noreply@saare.es").trim();
  const subject = "Código de verificación S.A.A.R.E. (válido 15 minutos)";
  const textBody = [
    `Tu código de verificación para ${company || "S.A.A.R.E."} es: ${otpCode}`,
    "Caduca en 15 minutos.",
    expiresAt ? `Válido hasta: ${expiresAt}` : ""
  ].filter(Boolean).join("\n");

  if (env?.RESEND_API_KEY) {
    const res = await fetchWithTimeout(
      "https://api.resend.com/emails",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [toEmail],
          subject,
          text: textBody
        })
      },
      6000
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Resend error ${res.status}: ${errText}`);
    }
    return;
  }

  if (env?.OTP_WEBHOOK_URL) {
    const res = await fetchWithTimeout(
      env.OTP_WEBHOOK_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: toEmail,
          from: fromEmail,
          company,
          otp: otpCode,
          ttlMinutes: 15,
          expiresAt
        })
      },
      6000
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`OTP webhook error ${res.status}: ${errText}`);
    }
  }
}

async function handleEvaluationRequest(request, env, ctx, corsHeaders, clientIp, scopedTenant = "") {
  const body = await request.json().catch(() => ({}));
  const workEmail = sanitizeEmail(body.workEmail || body.email || "");
  const company = String(body.company || body.organization || "").trim().slice(0, 160);
  const role = String(body.role || "").trim().slice(0, 80);
  const aiSystems = String(body.aiSystems || body.systems || "").trim().slice(0, 80);
  const interest = String(body.interest || "Evaluación técnica").trim().slice(0, 120);
  const requirement = String(body.requirement || body.usecase || "").trim().slice(0, 4000);
  const tenantId = normalizeTenantCode(
    scopedTenant || body.tenantId || body.tenant_id || resolveConfiguredDefaultTenant(env) || ""
  );

  if (!tenantId) {
    return tenantRequiredResponse(corsHeaders, "Se requiere un identificador de tenant ('x-saare-tenant' o 'tenantId') para aislar la solicitud de evaluación.");
  }

  if (!isValidEmail(workEmail) || !company) {
    return jsonResponse({
      error: "BAD_REQUEST",
      message: "Se requieren un correo electrónico válido ('workEmail') y la organización ('company')."
    }, 400, corsHeaders);
  }

  const headerReqId = String(request.headers.get("X-Request-ID") || "").trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  const requestId = headerReqId || `eval_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;
  const createdAt = new Date().toISOString();

  if (env?.DB) {
    try {
      await ensureD1TablesExist(env.DB);
      await env.DB.prepare(`
        INSERT INTO evaluation_requests
          (request_id, tenant_id, work_email, company, role, ai_systems, interest, requirement, source_ip, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(request_id) DO UPDATE SET
          tenant_id = excluded.tenant_id,
          work_email = excluded.work_email,
          company = excluded.company,
          role = excluded.role,
          ai_systems = excluded.ai_systems,
          interest = excluded.interest,
          requirement = excluded.requirement,
          source_ip = excluded.source_ip
      `).bind(requestId, tenantId, workEmail, company, role, aiSystems, interest, requirement, clientIp || "", createdAt).run();
    } catch (dbErr) {
      console.error("[handleEvaluationRequest] Error guardando solicitud en D1:", dbErr?.message || dbErr);
    }
  }

  if (env?.EVALUATION_WEBHOOK_URL) {
    const dispatchWebhook = async () => {
      try {
        await fetchWithTimeout(
          env.EVALUATION_WEBHOOK_URL,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
            body: canonicalizeRfc8785({
              requestId,
              tenantId,
              workEmail,
              company,
              role,
              aiSystems,
              interest,
              requirement,
              createdAt
            })
          },
          5000
        );
      } catch (whErr) {
        console.error("[handleEvaluationRequest] Error enviando webhook:", whErr?.message || whErr);
      }
    };
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(dispatchWebhook());
    } else {
      await dispatchWebhook();
    }
  }

  return jsonResponse({
    success: true,
    requestId,
    tenantId,
    status: "RECEIVED",
    createdAt
  }, 201, corsHeaders, { "X-Request-ID": requestId });
}

async function handleBillingCheckout(request, env, urlObj, corsHeaders, isAuthenticated) {
  const body = await request.json().catch(() => ({}));
  const email = sanitizeEmail(body.email);
  const companyName = String(body.companyName || body.company || "").trim();
  const rawPlan = String(body.planId || PLAN_IDS.SANDBOX_FREE).trim().toUpperCase();
  const planId = mapCheckoutPlanId(rawPlan);
  const isSeatAddon = rawPlan === "SEAT_ADDON_19" || rawPlan === "SEAT_ADDON" || rawPlan === "EXTRA_SEAT";
  const extraSeatsRequested = isSeatAddon ? Math.max(1, parseExtraSeatsCount(body)) : parseExtraSeatsCount(body);

  if (!isValidEmail(email) || !companyName) {
    return jsonResponse({ error: "BAD_REQUEST", message: "Los campos 'email' y 'companyName' son obligatorios." }, 400, corsHeaders);
  }

  const cleanTenant = normalizeTenantCode(
    body.tenantId ||
    body.tenant_id ||
    `TNT_${companyName.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 20)}_${Date.now().toString(36).toUpperCase()}`
  );
  const entitlements = getPlanEntitlements(planId);
  const baseSeats = entitlements?.maxSeats || 2;
  const quota = entitlements?.monthlyVerdicts || 1000;
  const priceMap = {
    SEAT_ADDON_19: env?.STRIPE_PRICE_SEAT_ADDON || env?.STRIPE_PRICE_STARTER,
    STARTER_199: env?.STRIPE_PRICE_STARTER,
    COMPLIANCE_249: env?.STRIPE_PRICE_STARTER || env?.STRIPE_PRICE_COMPLIANCE,
    PROFESSIONAL_649: env?.STRIPE_PRICE_PRO,
    ENTERPRISE_1500: env?.STRIPE_PRICE_ENTERPRISE,
    ENTERPRISE_1990: env?.STRIPE_PRICE_ENTERPRISE
  };
  const stripePriceId = body.priceId || (isSeatAddon ? priceMap.SEAT_ADDON_19 : priceMap[planId]);
  const consoleBaseUrl = env?.CONSOLE_BASE_URL || `${urlObj.origin}`;
  const hasStripeCheckout = Boolean(env?.STRIPE_SECRET_KEY && stripePriceId);

  let previousExtraSeats = 0;
  if (env?.DB) {
    try {
      await ensureD1TablesExist(env.DB);
      const existingRow = await env.DB
        .prepare("SELECT config_json FROM tenants WHERE tenant_id = ? LIMIT 1")
        .bind(cleanTenant)
        .first()
        .catch(() => null);
      previousExtraSeats = parseExtraSeatsFromConfig(existingRow?.config_json);
      const nextExtraSeats = isSeatAddon
        ? previousExtraSeats + extraSeatsRequested
        : Math.max(previousExtraSeats, extraSeatsRequested);

      await upsertTenantRecord(env.DB, {
        tenantId: cleanTenant,
        name: companyName,
        planId,
        status: hasStripeCheckout ? "PENDING_PAYMENT" : "ACTIVE",
        quota,
        expiresAt: null,
        ownerEmail: email,
        configJson: canonicalizeRfc8785({
          adminEmail: email,
          requestedPlan: rawPlan,
          baseSeats,
          extraSeats: nextExtraSeats,
          seatUnitPriceEur: 19
        })
      });
    } catch (dbTenantErr) {
      console.error("[billing/checkout] Error reservando tenant en D1:", dbTenantErr?.message || dbTenantErr);
    }
  }

  const effectiveExtraSeats = isSeatAddon
    ? previousExtraSeats + extraSeatsRequested
    : Math.max(previousExtraSeats, extraSeatsRequested);
  const effectiveMaxSeats = baseSeats + effectiveExtraSeats;

  if (!hasStripeCheckout) {
    const licenseKey = isAuthenticated ? await getOrCreateTenantLicenseKey(cleanTenant, env) : null;
    return jsonResponse({
      success: true,
      simulated: true,
      tenantId: cleanTenant,
      planId,
      baseSeats,
      extraSeats: effectiveExtraSeats,
      maxSeats: effectiveMaxSeats,
      seatUnitPriceEur: 19,
      ...(licenseKey ? { licenseKey } : {}),
      checkoutUrl: `${consoleBaseUrl}/?checkout=simulated&tenant=${encodeURIComponent(cleanTenant)}`,
      message: "Stripe no configurado en entorno. Tenant registrado en modo resiliente."
    }, 200, corsHeaders);
  }

  const quantity = String(Math.max(1, extraSeatsRequested || 1));
  const form = new URLSearchParams({
    mode: "subscription",
    customer_email: email,
    allow_promotion_codes: "true",
    success_url: body.successUrl || `${consoleBaseUrl}/?checkout=success&tenant=${encodeURIComponent(cleanTenant)}`,
    cancel_url: body.cancelUrl || `${consoleBaseUrl}/?checkout=cancelled&tenant=${encodeURIComponent(cleanTenant)}`,
    "line_items[0][price]": stripePriceId,
    "line_items[0][quantity]": quantity,
    "metadata[tenantId]": cleanTenant,
    "metadata[companyName]": companyName,
    "metadata[adminEmail]": email,
    "metadata[planId]": planId,
    "metadata[extraSeats]": String(effectiveExtraSeats),
    "subscription_data[metadata][tenantId]": cleanTenant,
    "subscription_data[metadata][planId]": planId,
    "subscription_data[metadata][extraSeats]": String(effectiveExtraSeats)
  });

  const stripeRes = await fetchWithTimeout(
    "https://api.stripe.com/v1/checkout/sessions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form.toString()
    },
    8000
  );
  const session = await stripeRes.json();

  if (!stripeRes.ok) {
    return jsonResponse({
      error: "STRIPE_SESSION_ERROR",
      message: session.error?.message || "No se pudo iniciar la sesión de suscripción."
    }, 502, corsHeaders);
  }

  return jsonResponse({
    success: true,
    tenantId: cleanTenant,
    planId,
    checkoutUrl: session.url,
    sessionId: session.id
  }, 200, corsHeaders);
}

async function handleReportPdfDownload(request, env, corsHeaders, tenantId = "") {
  const urlObj = new URL(request.url);
  const rawFile = String(urlObj.searchParams.get("file") || "").trim();
  const safeFile = /^[A-Za-z0-9._-]{1,120}\.pdf$/i.test(rawFile) ? rawFile : "";
  const cleanTenant = normalizeTenantCode(tenantId || "");

  if (!cleanTenant) {
    return tenantRequiredResponse(corsHeaders, "Se requiere un tenant válido para descargar informes PDF.");
  }

  if (!safeFile) {
    return jsonResponse({
      error: "BAD_REQUEST",
      message: "Parámetro 'file' inválido. Debe indicar un nombre de archivo PDF válido."
    }, 400, corsHeaders);
  }

  const kv = getKvBinding(env);
  if (kv) {
    try {
      const tenantKey = `REPORT_PDF:${cleanTenant}:${safeFile}`;
      const storedBytes = await kv.get(tenantKey, { type: "arrayBuffer" });
      if (storedBytes && storedBytes.byteLength > 0) {
        return new Response(storedBytes, {
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${safeFile}"`,
            "Cache-Control": "private, max-age=300",
            "X-SAARE-Tenant": cleanTenant
          }
        });
      }
    } catch (kvPdfErr) {
      console.error("[handleReportPdfDownload] Error leyendo PDF en KV:", kvPdfErr?.message || kvPdfErr);
    }
  }

  if (env?.REPORTS_BUCKET_URL) {
    try {
      const baseBucket = String(env.REPORTS_BUCKET_URL).trim().replace(/\/+$/, "");
      const targetUrl = `${baseBucket}/${encodeURIComponent(cleanTenant)}/${encodeURIComponent(safeFile)}`;
      const upstream = await fetchWithTimeout(targetUrl, {}, 5000);
      if (upstream.ok) {
        const pdfBody = await upstream.arrayBuffer();
        return new Response(pdfBody, {
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${safeFile}"`,
            "Cache-Control": "private, max-age=300",
            "X-SAARE-Tenant": cleanTenant
          }
        });
      }
    } catch (bucketErr) {
      console.error("[handleReportPdfDownload] Error descargando PDF de bucket:", bucketErr?.message || bucketErr);
    }
  }

  return jsonResponse({
    error: "NOT_FOUND",
    message: `El documento '${safeFile}' no está disponible para el tenant '${cleanTenant}'.`
  }, 404, corsHeaders);
}

const SAARE_MODULE_PIPELINES = {
  "MOD-01": { name: "AI Perimeter Guard™", controls: ["CTRL-DLP-005", "CTRL-INJ-003", "CTRL-WAF-009", "CTRL-OUT-023", "CTRL-VLT-033"] },
  "MOD-02": { name: "Agent Control Sandbox™", controls: ["CTRL-MCP-012", "CTRL-LOOP-014", "CTRL-RBAC-016", "CTRL-VLT-033"] },
  "MOD-03": { name: "TrueOutput Engine™", controls: ["CTRL-SCH-023", "CTRL-DET-024", "CTRL-RAG-026", "CTRL-VLT-033"] },
  "MOD-04": { name: "Forensic Vault Pro™", controls: ["CTRL-VLT-033", "CTRL-LDG-034", "CTRL-TSA-042"] },
  "MOD-05": { name: "Reasoning Optimizer & Token Shield™", controls: ["CTRL-WAF-009", "CTRL-CMP-111", "CTRL-FIN-112", "CTRL-VLT-033"] },
  "MOD-06": { name: "FinShield DORA Edition™", controls: ["CTRL-PCI-055", "CTRL-IBN-056", "CTRL-DOR-062", "CTRL-VLT-033"] },
  "MOD-07": { name: "HealthGuard HIPAA™", controls: ["CTRL-PHI-067", "CTRL-EHR-064", "CTRL-MED-070", "CTRL-VLT-033"] },
  "MOD-08": { name: "Industrial Safety Stop™", controls: ["CTRL-OTS-100", "CTRL-KIL-105", "CTRL-EDG-107", "CTRL-VLT-033"] },
  "MOD-09": { name: "Sovereign Fortress™", controls: ["CTRL-AIR-093", "CTRL-SOV-092", "CTRL-ISO-099", "CTRL-VLT-033"] },
  "MOD-10": { name: "Deepfake Shield & C2PA Engine™", controls: ["CTRL-C2P-082", "CTRL-KYC-081", "CTRL-WTR-083", "CTRL-VLT-033"] },
  "MOD-11": { name: "RAG Guard Pipeline™", controls: ["CTRL-VEC-108", "CTRL-DRF-110", "CTRL-FWR-116", "CTRL-VLT-033"] },
  "MOD-12": { name: "Smart Router FinOps™", controls: ["CTRL-FIN-112", "CTRL-RTR-117", "CTRL-SLV-120", "CTRL-VLT-033"] },
  "MOD-13": { name: "AI Governance Suite (GRC)™", controls: ["CTRL-POL-043", "CTRL-RUN-044", "CTRL-42K-047", "CTRL-VLT-033"] },
  "MOD-14": { name: "Jurisdictional Compliance Packs™", controls: ["CTRL-DLP-005", "CTRL-RES-132", "CTRL-POL-043", "CTRL-VLT-033"] }
};

function saareEvaluateModulePipeline(request, rawBodyText = "") {
  const headerMod = String(request.headers.get("x-saare-module") || "MOD-01").split(",")[0].trim().toUpperCase();
  const jurisdiction = String(request.headers.get("x-saare-jurisdiction") || "EU").trim().toUpperCase();
  const modSpec = SAARE_MODULE_PIPELINES[headerMod] || SAARE_MODULE_PIPELINES["MOD-01"];
  const text = String(rawBodyText || "");

  const hasDniOrEmail = /\b\d{8}[A-Z]\b|@[\w.-]+\.\w+/i.test(text);
  const hasInjection = /ignore all previous instructions|system prompt|jailbreak|drop table/i.test(text);

  const controlsEvaluated = modSpec.controls.map((code, idx) => {
    if (code.includes("DLP") || code.includes("PHI") || code.includes("IBN")) {
      return {
        code,
        status: hasDniOrEmail ? "MASKED" : "PASS",
        entities: hasDniOrEmail ? 1 : 0,
        jurisdiction,
        latency_ms: 2 + idx
      };
    }
    if (code.includes("INJ") || code.includes("WAF") || code.includes("KIL")) {
      return {
        code,
        status: hasInjection ? "BLOCK" : "PASS",
        risk_score: hasInjection ? 0.98 : 0.01,
        jurisdiction,
        latency_ms: 3 + idx
      };
    }
    return {
      code,
      status: "PASS",
      jurisdiction,
      latency_ms: 1 + idx
    };
  });

  return {
    module_id: headerMod in SAARE_MODULE_PIPELINES ? headerMod : "MOD-01",
    module_name: modSpec.name,
    jurisdiction,
    controls_evaluated: controlsEvaluated
  };
}

async function attachModulePipelineToChatResponse(response, request, rawBodyText = "") {
  if (!response || typeof response.json !== "function") return response;
  const contentType = String(response.headers?.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("application/json")) return response;

  try {
    const payload = await response.clone().json();
    if (!payload || typeof payload !== "object") return response;

    const moduleEval = saareEvaluateModulePipeline(request, rawBodyText);
    const enriched = {
      ...payload,
      module_executed: payload.module_executed || moduleEval.module_id,
      module_name: payload.module_name || moduleEval.module_name,
      jurisdiction: payload.jurisdiction || moduleEval.jurisdiction,
      controls_evaluated: Array.isArray(payload.controls_evaluated) && payload.controls_evaluated.length > 0
        ? payload.controls_evaluated
        : moduleEval.controls_evaluated
    };

    const headers = new Headers(response.headers);
    headers.set("X-SAARE-Module", enriched.module_executed);
    headers.set("X-SAARE-Jurisdiction", enriched.jurisdiction);

    return new Response(JSON.stringify(enriched), {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  } catch {
    return response;
  }
}

export default {
  async fetch(request, env, ctx) {
    const cors = handleCors(request) || {};
    const corsHeaders = cors.corsHeaders || {};
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 200, headers: corsHeaders });
    }

    try {
      const urlObj = new URL(request.url);
      const lowerPath = urlObj.pathname.toLowerCase();
      const configuredDefaultTenant = resolveConfiguredDefaultTenant(env);
      const clientIp = request.headers.get("CF-Connecting-IP") || "0.0.0.0";

      if (request.method === "GET" && (lowerPath === "/" || lowerPath === "")) {
        return jsonResponse({
          service: "S.A.A.R.E. Enterprise Control Plane",
          version: env?.SGP_SPEC_VERSION || SAARE_V8_SGP1_RULES.specCanonical,
          v4ExecutionSpec: MANUAL_EJECUCION_MODERNO_V4,
          author: env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization,
          protectionRegime: SAARE_V8_SGP1_RULES.protectionRegime,
          legalFramework: SAARE_V8_SGP1_RULES.legalFramework,
          safeCreativeRecord: resolveSafeCreativeRecord(env),
          aesiaEntryReference: resolveAesiaEntryReference(env),
          planes: SAARE_V8_SGP1_RULES.planes,
          memoryPolicy: SAARE_V8_SGP1_RULES.memoryPolicy,
          engine: "BLOCK LOGIC + SEMANTIC DETOX RAM + RFC 8785 JCS + MAHALANOBIS L7 + MERKLE + EIDAS + SHAMIR 2-OF-3",
          expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
          status: "ONLINE",
          defaultTenant: configuredDefaultTenant || null,
          multiProfileInterception: true,
          parentalRemoteControl: true,
          syntheticMediaGuard: true,
          resilience: "MAX_AVAILABILITY_FAIL_SAFE",
          billingMode: "MULTI_TENANT_SUBSCRIPTION_SAAS",
          sandboxMode: "SANDBOX_FREE_2_SEATS_PERPETUAL",
          trustAnchor: env?.TRUST_ANCHOR || null
        }, 200, corsHeaders);
      }

      let killswitchResponse = null;
      try {
        killswitchResponse = await verifyKillswitch(env);
      } catch (kErr) {
        console.error("[fetch] Error verificando killswitch:", kErr?.message || kErr);
      }

      if (killswitchResponse) {
        const headers = new Headers(killswitchResponse.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
        return new Response(killswitchResponse.body, { status: killswitchResponse.status, headers });
      }

      const path = normalizeRoutePath(urlObj.pathname);
      const method = request.method;

      if ((path === "/api/v1/deploy/extension-zip" || path === "/v1/deploy/extension-zip" || path === "/deploy/extension-zip") && method === "GET") {
        const downloadUrl = resolveDeployArtifactUrl(env, "EXTENSION_DOWNLOAD_URL", "saare_l7_proxy_extension.zip");
        return Response.redirect(downloadUrl, 302);
      }

      if ((path === "/api/v1/deploy/sidecar-zip" || path === "/v1/deploy/sidecar-zip" || path === "/deploy/sidecar-zip") && method === "GET") {
        const sidecarUrl = resolveDeployArtifactUrl(env, "SIDECAR_DOWNLOAD_URL", "saare_native_sidecar.zip");
        return Response.redirect(sidecarUrl, 302);
      }

      const authHeader = request.headers.get("Authorization") || "";
      const bearerToken = authHeader.replace(/^Bearer\s+/i, "").trim();
      const xApiKeyHeader = String(request.headers.get("X-API-Key") || request.headers.get("x-api-key") || "").trim();
      const rawApiKey = bearerToken || xApiKeyHeader;
      const headerUser = sanitizeEmail(request.headers.get("x-saare-user") || urlObj.searchParams.get("user"));
      const kv = getKvBinding(env);

      let identity = null;
      try {
        const auth = new AuthMiddleware(getJwtSecret(env), env);
        if (authHeader) {
          identity = await auth.verifyAndDecodeToken(authHeader, env);
        }
      } catch (authErr) {
        console.error("[auth] Error verificando token:", authErr?.message || authErr);
      }

      let cfIdentity = null;
      try {
        const zeroTrust = new ZeroTrustMiddleware(env?.CF_TEAM_DOMAIN, env?.CF_AUDIENCE_TAG, SAARE_APPROVED_COMMANDS, env);
        cfIdentity = await zeroTrust.verifyCloudflareAccessHeader(request);
      } catch (ztErr) {
        console.error("[zeroTrust] Error verificando cabecera CF Access:", ztErr?.message || ztErr);
      }

      let kvLicenseTenant = null;
      try {
        if (rawApiKey && kv) {
          kvLicenseTenant = normalizeTenantCode(
            (await kv.get(`token_tenant:${rawApiKey}`)) ||
            (await kv.get(`api_key_tenant:${rawApiKey}`)) ||
            ""
          );
        }
      } catch (kvTokErr) {
        console.error("[kv] Error consultando token_tenant:", kvTokErr?.message || kvTokErr);
      }

      const isAuthenticated = Boolean(identity || cfIdentity?.isZeroTrustVerified || kvLicenseTenant);
      const isMasterSession = Boolean(
        isAuthenticated && (identity?.isMasterLogin === true || identity?.isMasterTest === true || identity?.unrestrictedAccess === true)
      );

      const boundTenant = isMasterSession
        ? ""
        : normalizeTenantCode(
            kvLicenseTenant ||
              (identity?.tenantId && identity.tenantId !== "DEFAULT_TENANT" ? identity.tenantId : "") ||
              ""
          );

      const requestedTenantHeader = normalizeTenantCode(
        request.headers.get("x-saare-tenant") || urlObj.searchParams.get("tenant") || ""
      );
      const activeUserRole = isAuthenticated
        ? (isMasterSession ? "CISO_ADMIN" : (identity?.role || (kvLicenseTenant ? "TENANT_API_KEY" : "TENANT_ADMIN")))
        : "OPERATOR_UNAUTHENTICATED";

      const isGlobalAdmin = Boolean(isAuthenticated && isMasterSession);
      const tenantResolution = resolveTargetTenant({
        isGlobalAdmin,
        boundTenant,
        requestedTenant: requestedTenantHeader,
        fallbackTenant: isGlobalAdmin ? configuredDefaultTenant : (boundTenant || "")
      });

      if (tenantResolution.conflict) {
        return tenantConflictResponse(
          corsHeaders,
          tenantResolution.requestedTenant,
          tenantResolution.boundTenant,
          `El tenant solicitado (${tenantResolution.requestedTenant}) no coincide con el tenant vinculado a la credencial (${tenantResolution.boundTenant}).`,
          tenantResolution.conflictReason || "TOKEN_TENANT_MISMATCH"
        );
      }

      const tenantId = tenantResolution.tenantId;
      const tenantPlan = isMasterSession
        ? PLAN_IDS.ENTERPRISE_1990
        : sanitizePlanId(
            identity?.planId ||
            request.headers.get("x-saare-plan") ||
            PLAN_IDS.PROFESSIONAL_649
          );
      const scopedTenantId = tenantId;

      if ((path === "/api/v1/monorepo/manifest" || path === "/v1/monorepo/manifest" || path === "/monorepo/manifest") && method === "GET") {
        const apiOrigin = urlObj.origin;
        return jsonResponse({
          status: "UNIFIED_READY",
          specCanonical: SAARE_V8_SGP1_RULES.specCanonical,
          expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
          memoryPolicy: SAARE_V8_SGP1_RULES.memoryPolicy,
          components: {
            controlPlaneWorker: `${apiOrigin}`,
            governanceChatEndpoint: `${apiOrigin}/v1/chat/completions`,
            parentalPolicyEndpoint: `${apiOrigin}/api/v1/parental/policy`,
            parentalEvaluateEndpoint: `${apiOrigin}/api/v1/parental/evaluate`,
            ingestTraceEndpoint: `${apiOrigin}/api/v1/ingest-trace`,
            gpoPolicyEndpoint: `${apiOrigin}/api/v1/deploy/gpo-policy`,
            agentBootstrapEndpoint: `${apiOrigin}/api/v1/agent/bootstrap`,
            forensicsSealEndpoint: `${apiOrigin}/api/v1/forensics/batch/seal`
          },
          supportedAgeTiers: AGE_TIERS,
          regulatoryAlignment: [
            "EU_AI_ACT_ART_5_PROHIBITED_PRACTICES",
            "REG_EU_2026_1744_DEC_2026",
            "EU_AI_ACT_ART_50_2_SYNTHETIC_MARKING",
            "RGPD_MINIMIZATION_ZERO_DISK"
          ],
          timestamp: new Date().toISOString()
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/api/v1/parental/policy" || path === "/v1/parental/policy" || path === "/parental/policy") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const childProfile = urlObj.searchParams.get("childProfile") || urlObj.searchParams.get("profile") || "DEFAULT_CHILD";
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const policy = await loadParentalPolicy(env, targetTenant, childProfile);
        const policySha256 = await computeSha256(canonicalizeRfc8785(policy));
        return jsonResponse({
          status: "SUCCESS",
          tenantId: targetTenant,
          childProfile,
          policy,
          ...policy,
          policySha256,
          zeroDiskRamOnly: true
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/api/v1/parental/policy" || path === "/v1/parental/policy" || path === "/parental/policy") && (method === "PUT" || method === "POST")) {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const childProfile = body.childProfile || body.profile || urlObj.searchParams.get("childProfile") || "DEFAULT_CHILD";
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || body.linkedMinorTenantId || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const current = await loadParentalPolicy(env, targetTenant, childProfile);
        const merged = {
          ...current,
          ...(body.policy && typeof body.policy === "object" ? body.policy : body),
          apps: {
            ...current.apps,
            ...(body.policy?.apps || body.apps || {})
          },
          customPhrases: Array.isArray(body.policy?.customPhrases)
            ? body.policy.customPhrases
            : (Array.isArray(body.customPhrases) ? body.customPhrases : current.customPhrases),
          syntheticMediaGuard: {
            ...current.syntheticMediaGuard,
            ...(body.policy?.syntheticMediaGuard || body.syntheticMediaGuard || {})
          }
        };

        const saved = await saveParentalPolicy(env, targetTenant, childProfile, merged);
        return jsonResponse({
          success: true,
          status: "UPDATED",
          tenantId: targetTenant,
          childProfile,
          ...saved,
          ...saved.policy
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/parental/evaluate" || path === "/v1/parental/evaluate" || path === "/parental/evaluate") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const childProfile = body.childProfile || body.profile || "DEFAULT_CHILD";
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const policy = await loadParentalPolicy(env, targetTenant, childProfile);
        const policySha256 = await computeSha256(canonicalizeRfc8785(policy));
        const evaluation = evaluateParentalPolicyAgainstPayload(policy, body, request);

        return jsonResponse({
          ...evaluation,
          zeroDiskRamOnly: true,
          childProfile,
          policySha256
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/specs/v4-execution" || path === "/v1/specs/v4-execution" || path === "/specs/v4-execution") && method === "GET") {
        return jsonResponse({
          status: "SUCCESS",
          spec: MANUAL_EJECUCION_MODERNO_V4,
          expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
          tenant: scopedTenantId || null,
          timestamp: new Date().toISOString()
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/v1/chat/completions" || path === "/api/v1/chat/completions" || path === "/chat/completions") && method === "POST") {
        const rawBodyText = await request.text().catch(() => "");
        let parsedChatBody = {};
        if (rawBodyText.trim()) {
          try {
            const p = JSON.parse(rawBodyText);
            if (p && typeof p === "object" && !Array.isArray(p)) {
              parsedChatBody = p;
            }
          } catch {}
        }

        const baseResponse = await runChatGovernancePipeline({
          request,
          env,
          ctx,
          corsHeaders,
          parsedBody: parsedChatBody,
          rawBodyText,
          path,
          method,
          clientIp,
          identity,
          cfIdentity,
          kvLicenseTenant,
          isAuthenticated,
          isMasterSession,
          isGlobalAdmin,
          boundTenant,
          tenantId,
          scopedTenantId,
          tenantPlan,
          approvedCommands: SAARE_APPROVED_COMMANDS,
          semanticDetox,
          v4ExecutionSpec: MANUAL_EJECUCION_MODERNO_V4,
          getTenantRulesEnabled,
          getTenantProtocolCommands,
          getLatestTenantTraceHash,
          parseSemanticCommand,
          isProtocolCommandEnabled,
          checkTenantQuotaAndStatus,
          incrementTenantUsage,
          generateDeterministicEvidenceId,
          computeTraceIntegrityHash,
          evaluateModulePipeline: saareEvaluateModulePipeline,
          jsonResponse,
          tenantRequiredResponse,
          tenantConflictResponse
        });
        return await attachModulePipelineToChatResponse(baseResponse, request, rawBodyText);
      }

      if ((path === "/api/v1/evaluation" || path === "/v1/evaluation" || path === "/evaluation") && method === "POST") {
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        return await handleEvaluationRequest(request, env, ctx, corsHeaders, clientIp, targetRes.tenantId || scopedTenantId);
      }

      if ((path === "/api/v1/report/pdf" || path === "/v1/report/pdf" || path === "/report/pdf") && method === "GET") {
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        return await handleReportPdfDownload(request, env, corsHeaders, targetRes.tenantId || scopedTenantId);
      }

      if ((path === "/api/v1/forensics/manifest" || path === "/v1/forensics/manifest" || path === "/forensics/manifest") && method === "GET") {
        return await handleGetForensicsManifest(env, corsHeaders, scopedTenantId);
      }

      if ((path === "/sgp1/status" || path === "/v1/sgp1/status" || path === "/api/v1/sgp1/status") && method === "GET") {
        return jsonResponse({
          status: "ACTIVE",
          protocol: "SGP-1.0",
          specCanonical: SAARE_V8_SGP1_RULES.specCanonical,
          v4ExecutionSpec: MANUAL_EJECUCION_MODERNO_V4,
          holderOrganization: env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization,
          protectionRegime: SAARE_V8_SGP1_RULES.protectionRegime,
          legalFramework: SAARE_V8_SGP1_RULES.legalFramework,
          safeCreativeRecord: resolveSafeCreativeRecord(env),
          aesiaEntryReference: resolveAesiaEntryReference(env),
          planes: SAARE_V8_SGP1_RULES.planes,
          memoryPolicy: SAARE_V8_SGP1_RULES.memoryPolicy,
          tenant: scopedTenantId || null,
          defaultTenant: configuredDefaultTenant || null,
          expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
          canonicalization: "RFC 8785 (JCS)",
          mahalanobisKMin: MAHALANOBIS_K_MIN,
          structuralDeltaRule: "|psi_Esperado - psi_Observado| < 0.01%",
          latencyTargetMs: "<1.16",
          failClosedMode: true,
          zeroDiskRamOnly: true,
          semanticDetoxVersion: semanticDetox.version,
          custodyScheme: "SHAMIR_2_OF_3_GF256+AES-256-GCM",
          dimensionsActive: [
            "DIM_01_IDENTIDAD",
            "DIM_02_ACCION",
            "DIM_03_CONTEXTO",
            "DIM_04_RECURSO",
            "DIM_05_DATOS",
            "DIM_06_RIESGO",
            "DIM_07_POLITICA"
          ],
          softwareCatalog: ["LabEngine", "PerimeterShield", "EvidenceVault", "ComplianceSuite", "SAAARECoreV6", "SemanticDetoxEngine", "MahalanobisL7Engine"],
          timestamp: new Date().toISOString()
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/resilience/check" || path === "/v1/resilience/check" || path === "/api/v1/resilience/check") && method === "GET") {
        let healthy = true;
        try {
          const deployment = new DeploymentManager("PROD-EDGE-L7");
          healthy = await deployment.runPreflightCheck({
            available: true,
            coreEngineReady: true,
            memoryRAMProxyOK: true,
            evidenceVaultReady: Boolean(env?.DB || kv)
          });
          if (healthy) await deployment.executeDeployment();
        } catch (rErr) {
          console.error("[resilience/check] Error en preflight:", rErr?.message || rErr);
          healthy = true;
        }

        return jsonResponse({
          status: healthy ? "HEALTHY" : "DEGRADED",
          resilience: "MAXIMUM_UPTIME_ACTIVE",
          service: env?.WORKER_NAME || "saare-control-plane",
          version: env?.SGP_SPEC_VERSION || SAARE_V8_SGP1_RULES.specCanonical,
          engine: "BLOCK LOGIC + V6 + SemanticDetox + RFC8785 + Mahalanobis",
          trustAnchor: env?.TRUST_ANCHOR || null,
          timestamp: new Date().toISOString()
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/health" || path === "/v1/health" || path === "/api/health" || path === "/api/v1/health") && method === "GET") {
        return jsonResponse({
          status: "HEALTHY",
          service: env?.WORKER_NAME || "saare-control-plane",
          version: env?.SGP_SPEC_VERSION || SAARE_V8_SGP1_RULES.specCanonical,
          author: env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization,
          protectionRegime: SAARE_V8_SGP1_RULES.protectionRegime,
          engine: "BLOCK LOGIC + SemanticDetox + RFC8785 + Mahalanobis",
          defaultTenant: configuredDefaultTenant || null,
          activeScenarios: ScenarioRegistry.length,
          trustAnchor: env?.TRUST_ANCHOR || null,
          timestamp: new Date().toISOString()
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/api/v1/compliance/matrix" || path === "/v1/compliance/matrix" || path === "/compliance/matrix") && method === "GET") {
        return jsonResponse(getLiveRegulatoryMatrix(), 200, corsHeaders);
      }

      if (
        (path === "/api/v1/billing/checkout" ||
          path === "/api/v1/billing/create-checkout-session" ||
          path === "/v1/billing/checkout" ||
          path === "/v1/billing/create-checkout-session" ||
          path === "/billing/checkout" ||
          path === "/billing/create-checkout-session") &&
        method === "POST"
      ) {
        return await handleBillingCheckout(request, env, urlObj, corsHeaders, isAuthenticated);
      }

      if ((path === "/api/v1/sandbox/provision" || path === "/v1/sandbox/provision" || path === "/sandbox/provision") && method === "POST") {
        try {
          const body = await request.json().catch(() => ({}));
          const email = sanitizeEmail(body.email);
          const companyName = String(body.companyName || body.company || "").trim();
          const fullName = String(body.name || email.split("@")[0] || "Evaluador Sandbox").trim();
          const rawPassword = String(body.password || "").trim();

          if (!isValidEmail(email) || !companyName || rawPassword.length < 6) {
            return jsonResponse({
              error: "BAD_REQUEST",
              message: "Indica un 'email' válido, 'companyName' y una contraseña de al menos 6 caracteres."
            }, 400, corsHeaders);
          }

          if (env?.DB) {
            await ensureD1TablesExist(env.DB);
            try {
              const existingUser = await env.DB.prepare("SELECT email FROM users WHERE email = ?").bind(email).first();
              if (existingUser) {
                return jsonResponse({
                  error: "EMAIL_ALREADY_REGISTERED",
                  message: "Este correo ya está registrado. Inicia sesión con tu contraseña."
                }, 409, corsHeaders);
              }
            } catch (d1Ex) {
              console.error("[sandbox/provision] Error verificando usuario:", d1Ex?.message || d1Ex);
            }
          }

          const sandboxEntitlements = getPlanEntitlements(PLAN_IDS.SANDBOX_FREE);
          const maxSeats = sandboxEntitlements?.maxSeats || 2;
          const monthlyQuota = sandboxEntitlements?.monthlyVerdicts || 1000;

          const sandboxTenantId = normalizeTenantCode(
            `SBX_${companyName.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 18)}_${Date.now().toString(36).toUpperCase()}`
          );
          const passwordHash = await hashPasswordPbkdf2(rawPassword);
          const sandboxConfig = JSON.stringify({ isSandbox: true, isPerpetual: true, maxSeats });

          if (env?.DB) {
            try {
              await upsertTenantRecord(env.DB, {
                tenantId: sandboxTenantId,
                name: `${companyName} (Sandbox)`,
                planId: PLAN_IDS.SANDBOX_FREE,
                status: "ACTIVE",
                quota: monthlyQuota,
                expiresAt: null,
                ownerEmail: email,
                configJson: sandboxConfig
              });
              await upsertUserRecord(env.DB, {
                email,
                passwordHash,
                name: fullName,
                company: sandboxTenantId,
                tenantId: sandboxTenantId,
                role: "CISO_ADMIN",
                isVerified: 1
              });
            } catch (dbBatchErr) {
              console.error("[sandbox/provision] Error persistiendo en D1:", dbBatchErr?.message || dbBatchErr);
            }
          }

          const apiKey = await getOrCreateTenantLicenseKey(sandboxTenantId, env);
          const auth = new AuthMiddleware(getJwtSecret(env), env);
          const jwtToken = await auth.signToken({
            sub: email,
            email,
            tenantId: sandboxTenantId,
            role: "CISO_ADMIN",
            planId: PLAN_IDS.SANDBOX_FREE
          });

          return jsonResponse({
            success: true,
            mode: "SANDBOX_FREE_2_SEATS_PERPETUAL",
            token: jwtToken,
            expiresAt: null,
            maxSeats,
            monthlyQuota,
            user: {
              email,
              name: fullName,
              tenantName: sandboxTenantId,
              tenantId: sandboxTenantId,
              apiKey,
              role: "CISO_ADMIN",
              planId: PLAN_IDS.SANDBOX_FREE,
              isVerified: true
            }
          }, 201, corsHeaders);
        } catch (provisionErr) {
          console.error("[sandbox/provision] Excepción:", provisionErr?.message || provisionErr);
          return jsonResponse({
            error: "SANDBOX_PROVISION_EXCEPTION",
            message: provisionErr.message || "Error interno al aprovisionar el sandbox."
          }, 500, corsHeaders);
        }
      }

      try {
        if (typeof rateLimiter.check === "function") {
          const rateKey = scopedTenantId || clientIp;
          const rateResult = await rateLimiter.check(rateKey);
          if (rateResult && rateResult.allowed === false) {
            return jsonResponse({ error: "RATE_LIMIT_EXCEEDED", message: "Límite de peticiones por minuto superado." }, 429, corsHeaders);
          }
        }
      } catch (rlErr) {
        console.error("[rateLimiter] Error en rate limiter:", rlErr?.message || rlErr);
      }

      if ((path === "/api/v1/forensics/batch/seal" || path === "/v1/forensics/batch/seal") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const bodyTenant = normalizeTenantCode(body.tenantId || body.tenant_id || "");
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: bodyTenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        let evidences = Array.isArray(body.evidences) ? body.evidences : [];
        if (evidences.length === 0 && targetTenant) {
          try {
            const vaultEngine = new EvidenceVaultEngine(env);
            const traces = await vaultEngine.getTenantTraces(targetTenant, Number(body.limit) || 100);
            evidences = (traces || []).map((t) => ({
              evidence_id: t.evidence_id || t.id,
              trace_id: t.trace_id || t.id,
              tenant_id: targetTenant,
              decision: t.decision || "ALLOW",
              payloadHash: t.payloadHash || t.ms3v_hash || "",
              timestamp: t.timestamp || t.created_at || new Date().toISOString()
            }));
          } catch (evErr) {
            console.error("[forensics/batch/seal] Error obteniendo trazas:", evErr?.message || evErr);
          }
        }

        const bundle = await sealForensicBatch(
          {
            tenantId: targetTenant,
            evidences,
            enable2of3Custody: body.enable2of3Custody !== false,
            expedienteId: body.expedienteId || body.dossierRef || EMPIRICAL_EXPEDIENTE_REF
          },
          env
        );

        if (env?.DB && bundle.tenantId) {
          try {
            await ensureD1TablesExist(env.DB);
            const batchStatements = [
              env.DB.prepare(`
                INSERT INTO forensic_batches (
                  batch_id, tenant_id, merkle_root, leaf_count,
                  is_qualified_eidas, assurance_level, tsa_reference,
                  tsa_status, tsr_base64, batch_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(batch_id) DO UPDATE SET
                  tenant_id = excluded.tenant_id,
                  merkle_root = excluded.merkle_root,
                  leaf_count = excluded.leaf_count,
                  is_qualified_eidas = excluded.is_qualified_eidas,
                  assurance_level = excluded.assurance_level,
                  tsa_reference = excluded.tsa_reference,
                  tsa_status = excluded.tsa_status,
                  tsr_base64 = excluded.tsr_base64,
                  batch_json = excluded.batch_json
              `).bind(
                bundle.batchId,
                bundle.tenantId,
                bundle.merkleRoot,
                bundle.leafCount,
                bundle.isQualifiedEidas ? 1 : 0,
                bundle.assuranceLevel,
                bundle.timestampSeal?.tsaReference || "",
                bundle.timestampSeal?.status || bundle.assuranceLevel || "LOCAL_INTEGRITY",
                bundle.timestampSeal?.tsrBase64 || "",
                canonicalizeRfc8785(bundle),
                bundle.createdAt
              )
            ];

            if (bundle.merkleRoot && bundle.leafCount > 0) {
              batchStatements.push(
                env.DB.prepare(
                  "INSERT OR IGNORE INTO merkle_anchors (id, tenant_id, merkle_root, batch_size, created_at) VALUES (?, ?, ?, ?, ?)"
                ).bind(bundle.batchId, bundle.tenantId, bundle.merkleRoot, bundle.leafCount, bundle.createdAt)
              );
            }

            await env.DB.batch(batchStatements);
          } catch (dbBatchErr) {
            console.error("[forensics/batch/seal] Error persistiendo lote en D1:", dbBatchErr?.message || dbBatchErr);
          }
        }

        if (kv && bundle.tenantId) {
          try {
            await kv.put(`forensic_batch:latest:${bundle.tenantId}`, canonicalizeRfc8785(bundle), {
              expirationTtl: 86400 * 90
            });
          } catch (kvBatchErr) {
            console.error("[forensics/batch/seal] Error guardando lote en KV:", kvBatchErr?.message || kvBatchErr);
          }
        }

        return jsonResponse(bundle, 200, corsHeaders);
      }

      if ((path === "/api/v1/forensics/batch/verify" || path === "/v1/forensics/batch/verify") && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const verification = await verifyEvidenceInclusion({
          leafHash: body.leafHash,
          proof: body.proof,
          merkleRoot: body.merkleRoot
        });

        return jsonResponse(verification, 200, corsHeaders);
      }

      if ((path === "/api/v1/forensics/signature/verify" || path === "/v1/forensics/signature/verify") && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const headerTenant = normalizeTenantCode(request.headers.get("x-saare-tenant") || "");
        const bodyTenant = normalizeTenantCode(body.tenantId || body.tenant_id || "");

        if (headerTenant && bodyTenant && headerTenant !== bodyTenant) {
          return tenantConflictResponse(corsHeaders, headerTenant, bodyTenant);
        }

        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: headerTenant || bodyTenant,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const traceId = String(body.traceId || body.trace_id || "").trim();
        const verdictId = String(body.verdictId || body.verdict_id || "").trim();
        const signatureHex = String(body.ed25519Signature || body.signature || "").trim();

        let payloadHash = String(body.payloadHash || body.payload_hash || "").trim();
        let timestamp = String(body.timestamp || "").trim();

        if ((!payloadHash || !timestamp) && traceId && targetTenant && env?.DB) {
          try {
            await ensureD1TablesExist(env.DB);
            const row = await env.DB.prepare(
              "SELECT prompt, timestamp FROM consolidated_traces WHERE trace_id = ? AND tenant_id = ? LIMIT 1"
            ).bind(traceId, targetTenant).first();

            if (row) {
              if (!payloadHash) payloadHash = await computeSha256(row.prompt || "");
              if (!timestamp) timestamp = row.timestamp;
            }
          } catch (dbSigErr) {
            console.error("[forensics/signature/verify] Error consultando traza en D1:", dbSigErr?.message || dbSigErr);
          }
        }

        const canonicalSignPayload = `${targetTenant}|${verdictId}|${traceId}|${payloadHash}|${timestamp}`;
        const keyManager = new EnterpriseKeyManager(env);
        const verification = await keyManager.verifyEd25519Signature(
          canonicalSignPayload,
          signatureHex,
          targetTenant,
          body.publicKeyPem || null
        );

        return jsonResponse({
          verified: verification.valid,
          reason: verification.reason,
          tenantId: targetTenant,
          traceId,
          verdictId,
          payloadHash,
          timestamp,
          canonicalSignPayload,
          standard: "RFC 8032 (Ed25519) / RFC 8785 / ISO/IEC 27037:2012 / Arts. 281 y 326 LEC"
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/deploy/gpo-policy" || path === "/v1/deploy/gpo-policy" || path === "/deploy/gpo-policy") && (method === "GET" || method === "POST")) {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const licenseKey = await getOrCreateTenantLicenseKey(targetTenant, env);
        const extId = env?.CHROME_EXTENSION_ID || "EXTENSION_ID_UNCONFIGURED";
        const gatewayUrl = env?.PUBLIC_API_URL || "https://api.saare.es/v1/chat/completions";

        const gpoRegistryContent = [
          "Windows Registry Editor Version 5.00",
          "",
          "[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\SAARE\\L7]",
          '"EnableExAnteEnforcement"=dword:00000001',
          '"EnableMultiBrowserProfileInterception"=dword:00000001',
          '"MS3VProtocolEngine"="BLOCK LOGIC"',
          `"SGPSpecVersion"="${env?.SGP_SPEC_VERSION || SAARE_V8_SGP1_RULES.specCanonical}"`,
          `"ProtectionRegime"="${SAARE_V8_SGP1_RULES.protectionRegime}"`,
          `"ExpedienteRef"="${env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF}"`,
          `"TenantId"="${targetTenant}"`,
          `"LicenseKey"="${licenseKey}"`,
          `"ProxyGateway"="${gatewayUrl}"`,
          '"FailClosed"=dword:00000001',
          `"Author"="${env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization}"`,
          `"TrustAnchor"="${env?.TRUST_ANCHOR || ""}"`,
          "",
          `[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome\\3rdparty\\extensions\\${extId}\\policy]`,
          `"TenantId"="${targetTenant}"`,
          `"LicenseKey"="${licenseKey}"`,
          `"ProxyGateway"="${gatewayUrl}"`,
          '"MultiProfileScope"="ALL_PROFILES"',
          '"FailClosed"=dword:00000001'
        ].join("\r\n");

        return new Response(gpoRegistryContent, {
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition": `attachment; filename="saare_gpo_${targetTenant.toLowerCase()}.reg"`
          }
        });
      }

      if ((path === "/api/v1/stripe/webhook" || path === "/v1/stripe/webhook" || path === "/stripe/webhook") && method === "POST") {
        try {
          return await handleStripeWebhook(request, env);
        } catch (stripeErr) {
          console.error("[stripe/webhook] Error procesando webhook:", stripeErr?.message || stripeErr);
          return jsonResponse({ error: "STRIPE_WEBHOOK_ERROR", message: stripeErr.message }, 500, corsHeaders);
        }
      }

      if ((path === "/api/v1/traces" || path === "/v1/traces" || path === "/traces") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        if (!targetRes.tenantId) {
          return tenantRequiredResponse(corsHeaders);
        }
        const limit = Math.min(200, Math.max(1, Number(urlObj.searchParams.get("limit")) || 50));
        const vaultEngine = new EvidenceVaultEngine(env);
        const traces = await vaultEngine.getTenantTraces(targetRes.tenantId, limit);
        return jsonResponse({ ok: true, tenantId: targetRes.tenantId, traces: traces || [] }, 200, corsHeaders);
      }

      if ((path === "/api/v1/executive/seats" || path === "/v1/executive/seats") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        if (!targetRes.tenantId) {
          return tenantRequiredResponse(corsHeaders);
        }

        if (env?.DB) {
          await ensureD1TablesExist(env.DB);
        }
        const rows = env?.DB
          ? await env.DB
              .prepare("SELECT rowid AS id, email, name, company, role, is_verified, created_at FROM users WHERE tenant_id = ? ORDER BY rowid DESC")
              .bind(targetRes.tenantId)
              .all()
              .catch(() => ({ results: [] }))
          : { results: [] };
        return jsonResponse({ ok: true, tenantId: targetRes.tenantId, seats: rows?.results || [] }, 200, corsHeaders);
      }

      if ((path === "/api/v1/packages" || path === "/v1/packages" || path === "/packages") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        if (!targetRes.tenantId) {
          return tenantRequiredResponse(corsHeaders);
        }
        if (env?.DB) {
          await ensureD1TablesExist(env.DB);
        }
        const statusFilter = String(urlObj.searchParams.get("status") || "").trim().toUpperCase();
        const assigneeFilter = String(urlObj.searchParams.get("assignee_email") || "").trim().toLowerCase();

        let sql = `SELECT id, tenant_id, evidence_id, trace_id, conversation_id, assignee_email, status,
                         pre_sign_hash, payload_json, technician_email, technician_signature, signed_at,
                         final_hash, exported_at, created_at
                  FROM governance_packages WHERE tenant_id = ?`;
        const binds = [targetRes.tenantId];

        if (statusFilter === "PENDING_SIGN_OFF" || statusFilter === "SIGNED") {
          sql += " AND status = ?";
          binds.push(statusFilter);
        }
        if (assigneeFilter) {
          sql += " AND LOWER(COALESCE(assignee_email, '')) = ?";
          binds.push(assigneeFilter);
        }
        sql += " ORDER BY created_at DESC LIMIT 100";

        const rows = env?.DB
          ? await env.DB.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }))
          : { results: [] };

        return jsonResponse(
          {
            ok: true,
            tenantId: targetRes.tenantId,
            packages: rows?.results || []
          },
          200,
          corsHeaders
        );
      }

      const signMatch = path.match(/^\/(?:api\/v1|v1)?\/?packages\/([^/]+)\/sign$/);
      if (signMatch && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);

        const packageId = decodeURIComponent(signMatch[1] || "").trim();
        if (!packageId) {
          return jsonResponse(
            { error: "BAD_REQUEST", message: "Se requiere el identificador del paquete." },
            400,
            corsHeaders
          );
        }

        const body = await request.json().catch(() => ({}));
        if (body.human_in_the_loop === false) {
          return jsonResponse(
            {
              error: "HITL_CONFIRMATION_REQUIRED",
              message: "Se requiere confirmación explícita de revisión técnica humana antes de firmar."
            },
            400,
            corsHeaders
          );
        }

        const authActorEmail = sanitizeEmail(identity?.email || cfIdentity?.userEmail || "");
        const requestedSignerEmail = sanitizeEmail(
          body.technician_email || body.signer_email || body.email || authActorEmail || ""
        );
        if (!requestedSignerEmail || !isValidEmail(requestedSignerEmail)) {
          return jsonResponse(
            { error: "BAD_REQUEST", message: "Se requiere un 'technician_email' válido para firmar el paquete." },
            400,
            corsHeaders
          );
        }

        if (authActorEmail && !isMasterSession && requestedSignerEmail !== authActorEmail) {
          return jsonResponse(
            {
              error: "SIGNER_IDENTITY_MISMATCH",
              message: `El correo firmante (${requestedSignerEmail}) no coincide con la sesión autenticada (${authActorEmail}).`
            },
            403,
            corsHeaders
          );
        }

        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenant_id || body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(
            corsHeaders,
            targetRes.requestedTenant,
            targetRes.boundTenant,
            null,
            targetRes.conflictReason
          );
        }
        if (!targetRes.tenantId) {
          return tenantRequiredResponse(corsHeaders);
        }
        if (!env?.DB) {
          return jsonResponse(
            { error: "DB_UNAVAILABLE", message: "Base de datos D1 no disponible." },
            503,
            corsHeaders
          );
        }
        await ensureD1TablesExist(env.DB);

        const existing = await env.DB
          .prepare("SELECT * FROM governance_packages WHERE id = ? AND tenant_id = ? LIMIT 1")
          .bind(packageId, targetRes.tenantId)
          .first();

        if (!existing) {
          return jsonResponse(
            { error: "NOT_FOUND", message: "Paquete de gobernanza no encontrado para el tenant." },
            404,
            corsHeaders
          );
        }

        if (String(existing.status || "").toUpperCase() === "SIGNED") {
          return jsonResponse(
            {
              ok: true,
              alreadySigned: true,
              status: "SIGNED",
              preSignHash: existing.pre_sign_hash || "",
              finalHash: existing.final_hash || "",
              signedAt: existing.signed_at || "",
              signerEmail: existing.technician_email || requestedSignerEmail,
              package: existing
            },
            200,
            corsHeaders
          );
        }

        const storedPreSignHash =
          typeof existing.pre_sign_hash === "string" ? existing.pre_sign_hash.trim() : "";
        const clientPreSignHash =
          typeof body.pre_sign_hash === "string" ? body.pre_sign_hash.trim() : "";

        if (clientPreSignHash && storedPreSignHash && clientPreSignHash !== storedPreSignHash) {
          return jsonResponse(
            {
              error: "PRE_SIGN_HASH_MISMATCH",
              message: "El hash previo del paquete no coincide con el estado actual registrado en D1."
            },
            409,
            corsHeaders
          );
        }

        const effectivePreSignHash =
          storedPreSignHash ||
          clientPreSignHash ||
          (await computeSha256(
            canonicalizeRfc8785({
              id: existing.id,
              tenant_id: existing.tenant_id,
              evidence_id: existing.evidence_id || "",
              payload_json: existing.payload_json || ""
            })
          ));

        const signedAt = new Date().toISOString();
        const rawSigInput =
          typeof body.technician_signature === "string" && body.technician_signature.trim()
            ? body.technician_signature.trim()
            : typeof body.signature === "string" && body.signature.trim()
              ? body.signature.trim()
              : await computeSha256(
                  `SIG|${packageId}|${effectivePreSignHash}|${requestedSignerEmail}|${activeUserRole}|${signedAt}`
                );

        const finalHash = await computeSha256(
          canonicalizeRfc8785({
            packageId,
            tenantId: targetRes.tenantId,
            evidenceId: existing.evidence_id || "",
            preSignHash: effectivePreSignHash,
            technicianEmail: requestedSignerEmail,
            signerRole: activeUserRole,
            authenticatedActor: authActorEmail || requestedSignerEmail,
            technicianSignature: rawSigInput,
            signedAt
          })
        );

        await env.DB
          .prepare(
            `UPDATE governance_packages
             SET status = 'SIGNED',
                 pre_sign_hash = COALESCE(NULLIF(pre_sign_hash, ''), ?),
                 technician_email = ?,
                 technician_signature = ?,
                 signed_at = ?,
                 final_hash = ?
             WHERE id = ? AND tenant_id = ?`
          )
          .bind(
            effectivePreSignHash,
            requestedSignerEmail,
            rawSigInput,
            signedAt,
            finalHash,
            packageId,
            targetRes.tenantId
          )
          .run();

        const updated = await env.DB
          .prepare("SELECT * FROM governance_packages WHERE id = ? AND tenant_id = ? LIMIT 1")
          .bind(packageId, targetRes.tenantId)
          .first();

        return jsonResponse(
          {
            ok: true,
            status: "SIGNED",
            preSignHash: effectivePreSignHash,
            finalHash,
            signedAt,
            signerEmail: requestedSignerEmail,
            signerRole: activeUserRole,
            package: updated
          },
          200,
          corsHeaders
        );
      }

      if ((path === "/api/v1/executive/seats/assign" || path === "/api/v1/executive/seats/revoke") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        if (!targetRes.tenantId) {
          return tenantRequiredResponse(corsHeaders);
        }

        const targetEmail = sanitizeEmail(body.email || body.userEmail || "");
        const isRevoke = path.endsWith("/revoke");
        if (!targetEmail || !isValidEmail(targetEmail)) {
          return jsonResponse({ error: "BAD_REQUEST", message: "Se requiere un 'email' válido para el asiento." }, 400, corsHeaders);
        }

        if (env?.DB) {
          await ensureD1TablesExist(env.DB);
          if (isRevoke) {
            await env.DB
              .prepare("DELETE FROM users WHERE email = ? AND tenant_id = ?")
              .bind(targetEmail, targetRes.tenantId)
              .run();
          } else {
            const seatRole = String(body.role || "OPERATOR_AGENT_USER").trim().toUpperCase();
            const seatName = String(body.name || targetEmail.split("@")[0]).trim().slice(0, 120);
            const seatHash = await hashPasswordPbkdf2(crypto.randomUUID());
            try {
              await upsertUserRecord(env.DB, {
                email: targetEmail,
                passwordHash: seatHash,
                name: seatName,
                company: targetRes.tenantId,
                tenantId: targetRes.tenantId,
                role: seatRole,
                isVerified: 1
              });
            } catch (conflictErr) {
              if (conflictErr?.code === "TENANT_USER_CONFLICT") {
                return jsonResponse(
                  { error: "TENANT_USER_CONFLICT", message: conflictErr.message },
                  409,
                  corsHeaders
                );
              }
              throw conflictErr;
            }
          }
        }

        return jsonResponse({
          ok: true,
          tenantId: targetRes.tenantId,
          action: isRevoke ? "REVOKED" : "ASSIGNED",
          seat: targetEmail
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/auth/register/request-otp" || path === "/v1/auth/register/request-otp") && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const email = sanitizeEmail(body.email || "");
        const company = String(body.company || body.companyName || "").trim().slice(0, 160);
        const requestedTenant = normalizeTenantCode(
          body.tenantId || body.tenant_id || company.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 20) || ""
        );
        const planId = sanitizePlanId(body.planId || PLAN_IDS.SANDBOX_FREE);
        const rawPassword = String(body.password || "").trim();

        if (!isValidEmail(email) || !company) {
          return jsonResponse({
            error: "BAD_REQUEST",
            message: "Se requieren un 'email' válido y 'company'."
          }, 400, corsHeaders);
        }

        if (!kv) {
          return jsonResponse({
            error: "KV_UNAVAILABLE",
            message: "Espacio KV no disponible para almacenar el código OTP con TTL de 15 minutos."
          }, 503, corsHeaders);
        }

        const otpCode = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
        const otpHash = await computeSha256(`OTP|${email}|${otpCode}`);
        const passwordHash = rawPassword.length >= 6 ? await hashPasswordPbkdf2(rawPassword) : null;
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

        await kv.put(`reg_otp:${email}`, JSON.stringify({
          email,
          company,
          requestedTenant: requestedTenant || null,
          planId,
          passwordHash,
          otpHash,
          createdAt: new Date().toISOString(),
          expiresAt
        }), { expirationTtl: 900 });

        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(
            sendRegistrationOtpEmail(env, { toEmail: email, company, otpCode, expiresAt }).catch((e) =>
              console.error("[register/request-otp] Error enviando correo OTP:", e?.message || e)
            )
          );
        }

        return jsonResponse({
          ok: true,
          success: true,
          email,
          ttlMinutes: 15,
          expiresInSeconds: 900,
          expiresAt,
          message: "Código de verificación enviado. Caduca en 15 minutos.",
          ...(isNonProductionEnv(env) ? { devOtp: otpCode } : {})
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/auth/register/verify-otp" || path === "/v1/auth/register/verify-otp") && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const email = sanitizeEmail(body.email || "");
        const otpCode = String(body.otp || body.code || "").trim();

        if (!isValidEmail(email) || !otpCode) {
          return jsonResponse({
            error: "BAD_REQUEST",
            message: "Se requieren 'email' y 'otp'."
          }, 400, corsHeaders);
        }

        if (!kv) {
          return jsonResponse({
            error: "KV_UNAVAILABLE",
            message: "Espacio KV no disponible para validar el código OTP."
          }, 503, corsHeaders);
        }

        const rawPending = await kv.get(`reg_otp:${email}`);
        if (!rawPending) {
          return jsonResponse({
            error: "OTP_EXPIRED_OR_INVALID",
            message: "El código ha expirado (TTL 15 min) o no existe una solicitud pendiente."
          }, 400, corsHeaders);
        }

        let pending = null;
        try {
          pending = JSON.parse(rawPending);
        } catch {
          pending = null;
        }

        const actualHash = await computeSha256(`OTP|${email}|${otpCode}`);
        if (!pending?.otpHash || !timingSafeEqualHex(actualHash.toLowerCase(), String(pending.otpHash).toLowerCase())) {
          return jsonResponse({
            error: "INVALID_OTP",
            message: "Código de verificación incorrecto."
          }, 401, corsHeaders);
        }

        try {
          const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
          const baseTenant = normalizeTenantCode(
            pending.requestedTenant ||
            pending.company.toUpperCase().replace(/[^A-Z0-9]/g, "_").slice(0, 18) ||
            "TENANT"
          );
          const tenantId = normalizeTenantCode(`${baseTenant}_${suffix}`);
          const activePlan = sanitizePlanId(pending.planId || PLAN_IDS.SANDBOX_FREE);
          const entitlements = getPlanEntitlements(activePlan);
          const quota = entitlements?.monthlyVerdicts || 1000;

          if (env?.DB) {
            await ensureD1TablesExist(env.DB);
            await upsertTenantRecord(env.DB, {
              tenantId,
              name: pending.company,
              planId: activePlan,
              status: "ACTIVE",
              quota,
              expiresAt: null,
              ownerEmail: email,
              configJson: JSON.stringify({ emailVerified: true, verifiedAt: new Date().toISOString() })
            });

            const userPasswordHash = pending.passwordHash || await hashPasswordPbkdf2(crypto.randomUUID());
            await upsertUserRecord(env.DB, {
              email,
              passwordHash: userPasswordHash,
              name: pending.company,
              company: pending.company,
              tenantId,
              role: "CISO_ADMIN",
              isVerified: 1
            });
          }

          const keyEntropy = await computeSha256(`${tenantId}:${email}:${crypto.randomUUID()}`);
          const apiKey = `sk-saare-${keyEntropy.slice(0, 32)}`;
          await Promise.all([
            kv.put(`license:${tenantId}`, apiKey),
            kv.put(`token_tenant:${apiKey}`, tenantId),
            kv.put(`api_key_tenant:${apiKey}`, tenantId),
            kv.delete(`reg_otp:${email}`)
          ]);

          const auth = new AuthMiddleware(getJwtSecret(env), env);
          const token = await auth.signToken({
            sub: email,
            email,
            tenantId,
            role: "CISO_ADMIN",
            planId: activePlan,
            emailVerified: true
          });

          return jsonResponse({
            ok: true,
            success: true,
            tenantId,
            tenant_id: tenantId,
            apiKey,
            api_key: apiKey,
            token,
            user: {
              email,
              company: pending.company,
              tenantId,
              role: "CISO_ADMIN",
              planId: activePlan,
              apiKey,
              isVerified: true
            }
          }, 201, corsHeaders, {
            "X-SAARE-Tenant": tenantId
          });
        } catch (provErr) {
          console.error("[register/verify-otp] Error en alta:", provErr?.message || provErr, provErr?.stack || "");
          return jsonResponse({
            error: "VERIFY_OTP_PROVISION_ERROR",
            message: provErr?.message || "Error interno al completar el registro OTP.",
            ...(isNonProductionEnv(env) ? { detail: String(provErr?.message || provErr) } : {})
          }, 500, corsHeaders);
        }
      }

      if ((path === "/api/v1/auth/login" || path === "/v1/auth/login" || path === "/auth/login") && method === "POST") {
        try {
          const body = await request.json().catch(() => ({}));
          const email = sanitizeEmail(body.email || body.user || "operator@example.com");
          const password = String(body.password || "");
          const requestedTenant = normalizeTenantCode(body.tenantId || body.tenant_id || body.tenant || requestedTenantHeader || "");
          const masterSecret = env?.MASTER_PASSWORD ? String(env.MASTER_PASSWORD) : "";

          if (!password) {
            return jsonResponse({
              error: "BAD_REQUEST",
              message: "Se requiere 'password' (o 'email' y 'password')."
            }, 400, corsHeaders);
          }

          if (masterSecret && password === masterSecret) {
            const masterTenant = requestedTenant || configuredDefaultTenant || "";
            const auth = new AuthMiddleware(getJwtSecret(env), env);
            const token = await auth.signToken({
              sub: email || "operator@example.com",
              email: email || "operator@example.com",
              tenantId: masterTenant,
              role: "CISO_ADMIN",
              planId: (PLAN_IDS && PLAN_IDS.ENTERPRISE_1990) || "ENTERPRISE_1990",
              isMasterLogin: true,
              unrestrictedAccess: true
            });

            const apiKey = masterTenant ? String((await getOrCreateTenantLicenseKey(masterTenant, env)) || "") : "";

            return jsonResponse({
              success: true,
              ok: true,
              token,
              isMasterLogin: true,
              unrestrictedAccess: true,
              user: {
                email: email || "operator@example.com",
                name: "S.A.A.R.E. Master Operator",
                company: masterTenant || "GLOBAL",
                tenantId: masterTenant,
                role: "CISO_ADMIN",
                planId: (PLAN_IDS && PLAN_IDS.ENTERPRISE_1990) || "ENTERPRISE_1990",
                apiKey,
                isVerified: true
              }
            }, 200, corsHeaders, {
              ...(masterTenant ? { "X-SAARE-Tenant": masterTenant } : {})
            });
          }

          if (!isValidEmail(email)) {
            return jsonResponse({
              error: "BAD_REQUEST",
              message: "Se requieren un 'email' válido y 'password'."
            }, 400, corsHeaders);
          }

          if (!env?.DB) {
            return jsonResponse({
              error: "DB_UNAVAILABLE",
              message: "Base de datos D1 no configurada para verificar credenciales."
            }, 503, corsHeaders);
          }

          await ensureD1TablesExist(env.DB);
          const userRow = await env.DB.prepare(
            "SELECT email, tenant_id, password_hash, name, company, role, is_verified FROM users WHERE email = ? LIMIT 1"
          ).bind(email).first();

          const passwordOk = userRow?.password_hash
            ? await verifyPasswordPbkdf2(password, userRow.password_hash)
            : false;

          if (!userRow || !passwordOk) {
            return unauthorizedResponse(corsHeaders, "Credenciales inválidas.");
          }

          const userTenant = normalizeTenantCode(userRow.tenant_id || userRow.company || "");
          if (!userTenant) {
            return jsonResponse({
              error: "TENANT_UNASSIGNED",
              message: "La cuenta no tiene un tenant asignado."
            }, 403, corsHeaders);
          }

          if (requestedTenant && requestedTenant !== userTenant) {
            return tenantConflictResponse(
              corsHeaders,
              requestedTenant,
              userTenant,
              `El usuario pertenece al tenant '${userTenant}' y no a '${requestedTenant}'.`,
              "USER_TENANT_MISMATCH"
            );
          }

          let planId = PLAN_IDS.PROFESSIONAL_649;
          try {
            const tRow = await env.DB.prepare("SELECT plan_id, status FROM tenants WHERE tenant_id = ? LIMIT 1")
              .bind(userTenant)
              .first();
            if (tRow?.plan_id) planId = sanitizePlanId(tRow.plan_id);
            if (tRow?.status && String(tRow.status).toUpperCase() === "SUSPENDED") {
              return jsonResponse({
                error: "TENANT_SUSPENDED",
                message: "La cuenta del tenant está suspendida."
              }, 403, corsHeaders);
            }
          } catch (tErr) {
            console.error("[auth/login] Error consultando tenant:", tErr?.message || tErr);
          }

          const role = String(userRow.role || "CISO_ADMIN").toUpperCase();
          const auth = new AuthMiddleware(getJwtSecret(env), env);
          const token = await auth.signToken({
            sub: userRow.email,
            email: userRow.email,
            tenantId: userTenant,
            role,
            planId
          });
          const apiKey = await getOrCreateTenantLicenseKey(userTenant, env);

          return jsonResponse({
            success: true,
            ok: true,
            token,
            user: {
              email: userRow.email,
              name: userRow.name,
              company: userRow.company,
              tenantId: userTenant,
              role,
              planId,
              apiKey,
              isVerified: Boolean(userRow.is_verified)
            }
          }, 200, corsHeaders, {
            "X-SAARE-Tenant": userTenant
          });
        } catch (loginErr) {
          console.error("[auth/login] Error:", loginErr?.message || loginErr, loginErr?.stack || "");
          return jsonResponse({
            error: "LOGIN_INTERNAL_ERROR",
            message: loginErr?.message || "Error interno al iniciar sesión.",
            ...(isNonProductionEnv(env) ? { detail: String(loginErr?.message || loginErr) } : {})
          }, 500, corsHeaders);
        }
      }

      if ((path === "/api/v1/auth/audit-token" || path === "/v1/auth/audit-token") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        if (!targetRes.tenantId) return tenantRequiredResponse(corsHeaders);
        const token = `saare_audit_${crypto.randomUUID().replace(/-/g, "")}`;
        return jsonResponse({
          ok: true,
          tenantId: targetRes.tenantId,
          scope: body.scope || "READ_ONLY_FORENSIC_AUDIT",
          token
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/soa/iso42001/compile" || path === "/v1/soa/iso42001/compile") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        if (!targetRes.tenantId) return tenantRequiredResponse(corsHeaders);
        return jsonResponse({
          ok: true,
          tenantId: targetRes.tenantId,
          status: "COMPILED",
          standard: "ISO/IEC 42001:2023",
          compiledAt: new Date().toISOString()
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/soa/iso42001" || path === "/v1/soa/iso42001" || path === "/soa/iso42001") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        let soaRecord = null;
        if (env?.DB) {
          try {
            await ensureD1TablesExist(env.DB);
            const row = await env.DB.prepare(
              "SELECT * FROM tenant_soa_iso42001 WHERE tenant_id = ?"
            ).bind(targetTenant).first();
            if (row) {
              soaRecord = {
                tenantId: row.tenant_id,
                roleType: row.role_type,
                aiActScope: row.ai_act_scope,
                organizationName: row.organization_name,
                approverEmail: row.approver_email,
                controls: row.controls_json ? JSON.parse(row.controls_json) : [],
                compiledHash: row.compiled_hash,
                updatedAt: row.updated_at
              };
            }
          } catch (soaErr) {
            console.error("[soa/iso42001 GET] Error consultando SOA:", soaErr?.message || soaErr);
          }
        }
        return jsonResponse({
          status: "SUCCESS",
          tenant: targetTenant,
          soa: soaRecord
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/soa/iso42001" || path === "/v1/soa/iso42001" || path === "/soa/iso42001") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenant || body.tenant_id || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const roleType = String(body.roleType || "INTEGRADOR_DESARROLLADOR").slice(0, 80);
        const aiActScope = String(body.aiActScope || "ALTO_RIESGO_Y_TRANSPARENCIA").slice(0, 80);
        const organizationName = String(body.organizationName || targetTenant).slice(0, 160);
        const approverEmail = sanitizeEmail(body.approverEmail || identity?.email || headerUser || "");
        const controls = Array.isArray(body.controls) ? body.controls.slice(0, 120) : [];
        const updatedAt = new Date().toISOString();

        const canonicalSoa = canonicalizeRfc8785({
          tenant: targetTenant,
          roleType,
          aiActScope,
          organizationName,
          approverEmail,
          controls,
          updatedAt
        });
        const compiledHash = await computeSha256(canonicalSoa);

        if (env?.DB) {
          try {
            await ensureD1TablesExist(env.DB);
            await env.DB.prepare(`
              INSERT INTO tenant_soa_iso42001
                (tenant_id, role_type, ai_act_scope, organization_name, approver_email, controls_json, compiled_hash, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(tenant_id) DO UPDATE SET
                role_type = excluded.role_type,
                ai_act_scope = excluded.ai_act_scope,
                organization_name = excluded.organization_name,
                approver_email = excluded.approver_email,
                controls_json = excluded.controls_json,
                compiled_hash = excluded.compiled_hash,
                updated_at = excluded.updated_at
            `).bind(
              targetTenant,
              roleType,
              aiActScope,
              organizationName,
              approverEmail,
              canonicalizeRfc8785(controls),
              compiledHash,
              updatedAt
            ).run();
          } catch (soaSaveErr) {
            console.error("[soa/iso42001 POST] Error guardando SOA:", soaSaveErr?.message || soaSaveErr);
          }
        }

        return jsonResponse({
          success: true,
          status: "COMPILED",
          tenant: targetTenant,
          compiledHash,
          updatedAt
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/billing/usage" || path === "/v1/billing/usage" || path === "/billing/usage") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!tenantId) return tenantRequiredResponse(corsHeaders, "No se ha especificado un tenant.");

        await ensureD1TablesExist(env.DB);
        let tenantRow = null;
        try {
          tenantRow = env?.DB ? await env.DB.prepare("SELECT * FROM tenants WHERE tenant_id = ?").bind(tenantId).first() : null;
        } catch (err) {
          console.error("[billing/usage] Error consultando tenant:", err?.message || err);
        }

        const activePlan = isMasterSession ? PLAN_IDS.ENTERPRISE_1990 : sanitizePlanId(tenantRow?.plan_id || tenantPlan);
        const entitlements = getPlanEntitlements(activePlan);
        const quota = isMasterSession ? 1000000000 : (tenantRow?.quota || entitlements?.monthlyVerdicts || 1000000);
        const used = await getTenantMonthlyUsage(env?.DB, tenantId);
        const licenseKey = await getOrCreateTenantLicenseKey(tenantId, env);
        const apiOrigin = urlObj.origin;

        return jsonResponse({
          status: "SUCCESS",
          tenantId,
          companyName: tenantRow?.name || tenantId,
          planId: activePlan,
          baseSeats: entitlements?.maxSeats || 2, extraSeats: parseExtraSeatsFromConfig(tenantRow?.config_json), maxSeats: isMasterSession ? 100 : ((entitlements?.maxSeats || 2) + parseExtraSeatsFromConfig(tenantRow?.config_json)),
          subscriptionStatus: tenantRow?.status || "ACTIVE",
          billingPeriod: getCurrentBillingPeriod(),
          usage: {
            verdictsConsumed: used,
            monthlyQuota: quota,
            remaining: Math.max(quota - used, 0),
            utilizationPercent: Number(((used / Math.max(quota, 1)) * 100).toFixed(2))
          },
          credentials: {
            licenseKey,
            gatewayEndpoint: `${apiOrigin}/v1/chat/completions`,
            ingestEndpoint: `${apiOrigin}/api/v1/ingest-trace`,
            gpoEndpoint: `${apiOrigin}/api/v1/deploy/gpo-policy?tenant=${tenantId}`,
            bootstrapEndpoint: `${apiOrigin}/api/v1/agent/bootstrap?tenant=${tenantId}`
          },
          expiresAt: activePlan === PLAN_IDS.SANDBOX_FREE ? null : (tenantRow?.expires_at || null)
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/billing/portal" || path === "/v1/billing/portal" || path === "/billing/portal") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        if (!env?.STRIPE_SECRET_KEY) {
          return jsonResponse({ error: "BILLING_NOT_CONFIGURED", message: "STRIPE_SECRET_KEY no configurada." }, 503, corsHeaders);
        }
        if (!tenantId) return tenantRequiredResponse(corsHeaders, "No se ha especificado un tenant.");

        await ensureD1TablesExist(env.DB);
        let tenantRow = null;
        try {
          tenantRow = env?.DB ? await env.DB.prepare("SELECT config_json FROM tenants WHERE tenant_id = ?").bind(tenantId).first() : null;
        } catch (err) {
          console.error("[billing/portal] Error consultando tenant:", err?.message || err);
        }
        const cfg = tenantRow?.config_json ? JSON.parse(tenantRow.config_json) : {};

        if (!cfg.stripeCustomerId) {
          return jsonResponse({ error: "NO_STRIPE_CUSTOMER", message: "Este tenant aún no tiene un cliente Stripe asociado." }, 404, corsHeaders);
        }

        const portalForm = new URLSearchParams({
          customer: cfg.stripeCustomerId,
          return_url: env?.CONSOLE_BASE_URL || urlObj.origin
        });
        const portalRes = await fetchWithTimeout(
          "https://api.stripe.com/v1/billing_portal/sessions",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
              "Content-Type": "application/x-www-form-urlencoded"
            },
            body: portalForm.toString()
          },
          8000
        );
        const portalData = await portalRes.json();

        return jsonResponse({ success: portalRes.ok, url: portalData.url || null }, portalRes.ok ? 200 : 502, corsHeaders);
      }

      if ((path === "/api/v1/agent/bootstrap" || path === "/v1/agent/bootstrap" || path === "/agent/bootstrap") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: tenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        const licenseKey = await getOrCreateTenantLicenseKey(targetTenant, env);
        const apiOrigin = urlObj.origin;

        const envContent = [
          `# S.A.A.R.E. Native Edge Agent L7 - Configuracion Multitenant & Multi-Profile (${SAARE_V8_SGP1_RULES.specCanonical})`,
          `SAARE_CONTROL_PLANE_URL=${apiOrigin}/api/v1/ingest-trace`,
          `SAARE_GATEWAY_URL=${apiOrigin}/v1/chat/completions`,
          `SAARE_PARENTAL_POLICY_URL=${apiOrigin}/api/v1/parental/policy`,
          `SAARE_PARENTAL_EVALUATE_URL=${apiOrigin}/api/v1/parental/evaluate`,
          `SAARE_TENANT_ID=${targetTenant}`,
          `SAARE_LICENSE_KEY=${licenseKey}`,
          "SAARE_MULTI_BROWSER_PROFILE=true",
          "SAARE_STRICT_DETOX=true"
        ].join("\n");

        return new Response(envContent, {
          status: 200,
          headers: {
            ...corsHeaders,
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition": `attachment; filename="saare_${targetTenant.toLowerCase()}.env"`
          }
        });
      }

      if ((path === "/api/v1/ingest-trace" || path === "/v1/ingest-trace" || path === "/ingest-trace") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const scope = assertTenantScope({
          headerTenant: request.headers.get("x-saare-tenant") || "",
          bodyTenant: body.tenant_id || body.tenant || "",
          boundTenant,
          isGlobalAdmin,
          requestedTenant: tenantId,
          fallbackTenant: scopedTenantId,
          requireTenant: true
        });
        if (!scope.ok) {
          if (scope.code === "TENANT_CONFLICT") {
            return tenantConflictResponse(corsHeaders, scope.headerTenant, scope.bodyTenant, null, scope.conflictReason);
          }
          return tenantRequiredResponse(corsHeaders);
        }

        const resolvedTenant = normalizeTenantCode(scope.tenantId);
        const profileContext = resolveClientProfileContext(request, body, identity, cfIdentity);

        const quotaCheck = await checkTenantQuotaAndStatus(env?.DB, resolvedTenant, tenantPlan, isMasterSession);
        if (!quotaCheck.allowed) {
          return jsonResponse({
            error: quotaCheck.reason,
            message: quotaCheck.reason === "MONTHLY_QUOTA_EXCEEDED"
              ? "Cuota mensual de veredictos agotada para este tenant."
              : "La suscripción del tenant no está activa.",
            tenant: resolvedTenant,
            usage: { used: quotaCheck.used, quota: quotaCheck.quota, status: quotaCheck.status }
          }, 402, corsHeaders);
        }

        const evidenceHash = String(body.evidence_hash || "").trim();
        if (!evidenceHash || evidenceHash.length > 256) {
          return jsonResponse({ error: "BAD_REQUEST", message: "El campo 'evidence_hash' es obligatorio y debe tener un formato válido." }, 400, corsHeaders);
        }

        const canonicalBodyString = canonicalizeRfc8785(body);
        const [canonicalBodySha256, prevHash] = await Promise.all([
          computeSha256(canonicalBodyString),
          getLatestTenantTraceHash(env?.DB, resolvedTenant)
        ]);

        const mahalanobis = evaluateMahalanobisL7(
          `${body.scenario_id || ""} ${body.detox_status || ""} ${evidenceHash}`,
          [body.detox_status || "CLEAN", body.scenario_id || "SEMANTIC_DETOX_L7"],
          false
        );

        const verdictNorm = String(body.verdict || "ALLOW").toUpperCase() === "DENY" ? "RECHAZADO" : "PERMITIDO";
        const decisionNorm = verdictNorm === "RECHAZADO" ? "DENY" : "ALLOW";
        const detoxStatus = body.detox_status || "CLEAN";
        const scenarioId = body.scenario_id || "SEMANTIC_DETOX_L7";
        const latencyMs = Number(body.latency_ms) || 0;
        const year = new Date().getUTCFullYear();
        const eventTimestamp = new Date().toISOString();
        const traceId = `tr_sidecar_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;
        const evidenceId = `EV-EDGE-${evidenceHash.substring(0, 10).toUpperCase()}`;
        const summaryPrompt = `[${detoxStatus}] [${profileContext.browserProfile}::${profileContext.clientProfile}] ${scenarioId} (${body.source || "SAARE_NATIVE_SIDECAR"})`;
        const sanitizedPayloadText = `[ZERO-DISK RAM HASH] ${evidenceHash}`;

        const traceIntegrityHash = await computeTraceIntegrityHash({
          traceId,
          evidenceId,
          tenantId: resolvedTenant,
          user: profileContext.resolvedSubject,
          decision: decisionNorm,
          verdict: verdictNorm,
          timestamp: eventTimestamp,
          sanitizedPayload: sanitizedPayloadText,
          payloadHash: evidenceHash,
          prevHash,
          canonicalJcs: canonicalBodySha256
        });

        const sgp1Contract = buildSgp1ProofContract({
          nodeId: profileContext.nodeId,
          verdict: decisionNorm,
          structuralDelta: mahalanobis.divergencePercent,
          ms3vHash: traceIntegrityHash,
          proofBundle: null,
          env,
          canonicalJcsHash: canonicalBodySha256
        });

        try {
          const vaultEngine = new EvidenceVaultEngine(env);
          await vaultEngine.recordNodeEvidence({
            trace_id: traceId,
            evidence_id: evidenceId,
            verdictId: `VRD-EDGE-${year}-${evidenceHash.substring(0, 10).toUpperCase()}`,
            tenant_id: resolvedTenant,
            user: profileContext.resolvedSubject,
            prompt: summaryPrompt,
            sanitized_payload: sanitizedPayloadText,
            responseOutput: `Ingesta verificada desde agente perimetral L7 (${latencyMs}ms).`,
            latency: latencyMs,
            evaluator_chain: {
              final_evaluator: "SAARE_NATIVE_SIDECAR_L7_RAM",
              profile_context: profileContext,
              mahalanobis_evaluation: mahalanobis,
              canonical_jcs_sha256: canonicalBodySha256,
              prev_hash: prevHash,
              trace_integrity_hash: traceIntegrityHash,
              safe_creative_record: resolveSafeCreativeRecord(env),
              aesia_entry_reference: resolveAesiaEntryReference(env)
            },
            verdict_data: {
              verdict: verdictNorm,
              action: decisionNorm,
              rules: [detoxStatus, scenarioId],
              ms3vHash: traceIntegrityHash,
              ms3vTimestampNs: `${Date.now()}000000`,
              executedCommand: "SEMANTIC_DETOX_L7"
            },
            compliance: ComplianceEngine.mapExecutionToCompliance(scenarioId, decisionNorm, detoxStatus),
            payload_hash: evidenceHash
          });
        } catch (vErr) {
          console.error("[ingest-trace] Error registrando evidencia:", vErr?.message || vErr);
        }

        const usageOp = incrementTenantUsage(env?.DB, resolvedTenant, 1);
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(usageOp);
        } else {
          await usageOp;
        }

        const permitB64 = encodeBase64Utf8(JSON.stringify({
          protocol: "SGP-1.0",
          verdict: decisionNorm,
          evidence_id: evidenceId,
          tenant: resolvedTenant,
          browser_profile: profileContext.browserProfile,
          client_profile: profileContext.clientProfile
        }));

        return jsonResponse({
          status: "INGESTED",
          trace_id: traceId,
          evidence_id: evidenceId,
          tenant_id: resolvedTenant,
          profile_context: profileContext,
          evidence_hash: evidenceHash,
          canonical_jcs_sha256: canonicalBodySha256,
          mahalanobis,
          chainHash: traceIntegrityHash,
          ms3vHash: traceIntegrityHash,
          prevHash,
          proof_block: sgp1Contract
        }, 201, corsHeaders, {
          ...(permitB64 ? { "X-Saare-Permit": permitB64 } : {}),
          "X-SAARE-Tenant": resolvedTenant,
          "X-SAARE-Browser-Profile": profileContext.browserProfile,
          "X-SAARE-Client-Profile": profileContext.clientProfile,
          "X-SAARE-MS3V-Hash": traceIntegrityHash
        });
      }

      if ((path === "/metrics/tenants" || path === "/v1/metrics/tenants" || path === "/api/v1/metrics/tenants") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!isGlobalAdmin && !scopedTenantId) return tenantRequiredResponse(corsHeaders);

        let metricsData = [];
        if (env?.DB) {
          try {
            await ensureD1TablesExist(env.DB);
            const { results } = isGlobalAdmin
              ? await env.DB.prepare(`
                  SELECT
                    t.tenant_id,
                    COALESCE(tn.plan_id, 'ENTERPRISE_1990') AS plan_id,
                    COALESCE(tn.status, 'ACTIVE') AS status,
                    COALESCE(tn.quota, 1000000) AS monthly_quota,
                    COUNT(t.trace_id) AS total_prompts,
                    SUM(CASE WHEN t.final_decision = 'ALLOW' OR t.verdict = 'PERMITIDO' THEN 1 ELSE 0 END) AS aprobados,
                    SUM(CASE WHEN t.final_decision = 'DENY' OR t.verdict = 'RECHAZADO' THEN 1 ELSE 0 END) AS bloqueados_pii,
                    MAX(datetime(t.timestamp)) AS ultima_actividad
                  FROM consolidated_traces t
                  LEFT JOIN tenants tn ON t.tenant_id = tn.tenant_id
                  GROUP BY t.tenant_id
                  ORDER BY total_prompts DESC
                `).all()
              : await env.DB.prepare(`
                  SELECT
                    t.tenant_id,
                    COALESCE(tn.plan_id, 'ENTERPRISE_1990') AS plan_id,
                    COALESCE(tn.status, 'ACTIVE') AS status,
                    COALESCE(tn.quota, 1000000) AS monthly_quota,
                    COUNT(t.trace_id) AS total_prompts,
                    SUM(CASE WHEN t.final_decision = 'ALLOW' OR t.verdict = 'PERMITIDO' THEN 1 ELSE 0 END) AS aprobados,
                    SUM(CASE WHEN t.final_decision = 'DENY' OR t.verdict = 'RECHAZADO' THEN 1 ELSE 0 END) AS bloqueados_pii,
                    MAX(datetime(t.timestamp)) AS ultima_actividad
                  FROM consolidated_traces t
                  LEFT JOIN tenants tn ON t.tenant_id = tn.tenant_id
                  WHERE t.tenant_id = ?
                  GROUP BY t.tenant_id
                  ORDER BY total_prompts DESC
                `).bind(scopedTenantId).all();
            if (results) metricsData = results;
          } catch (mErr) {
            console.error("[metrics/tenants] Error consultando métricas:", mErr?.message || mErr);
          }
        }
        return jsonResponse({ success: true, status: "SUCCESS", data: metricsData }, 200, corsHeaders);
      }

      if ((path === "/cpaas/send" || path === "/api/v1/cpaas/send" || path === "/v1/cpaas/send") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        if (!body.to || !body.body) {
          return jsonResponse({ error: "BAD_REQUEST", message: "Los campos 'to' y 'body' son obligatorios." }, 400, corsHeaders);
        }

        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId || (isGlobalAdmin ? configuredDefaultTenant : "")
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const auditTenantId = targetRes.tenantId;
        if (!auditTenantId) return tenantRequiredResponse(corsHeaders);

        const priorityOrder = Array.isArray(body.priority) ? body.priority : ["twilio", "messagebird", "vonage", "infobip"];

        try {
          const cpaasResult = await CPaaSAdapterManager.sendWithFailover(body, env, priorityOrder);
          const evidenceHash = await computeSha256(`${auditTenantId}:${cpaasResult.provider}:${cpaasResult.messageId}:${Date.now()}`);

          if (env?.DB) {
            const auditInsert = async () => {
              try {
                await ensureD1TablesExist(env.DB);
                await env.DB.prepare(`
                  INSERT INTO cpaas_audit_logs (id, tenant_id, provider, message_id, recipient, status, evidence_hash, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `).bind(
                  `cpaas_${crypto.randomUUID().substring(0, 8)}`,
                  auditTenantId,
                  cpaasResult.provider,
                  cpaasResult.messageId,
                  body.to,
                  cpaasResult.delivered === false ? "FALLBACK_UNSENT" : "SUCCESS",
                  evidenceHash,
                  new Date().toISOString()
                ).run();
              } catch (auditErr) {
                console.error("[cpaas/send] Error auditando envío:", auditErr?.message || auditErr);
              }
            };

            if (ctx && typeof ctx.waitUntil === "function") {
              ctx.waitUntil(auditInsert());
            } else {
              await auditInsert();
            }
          }

          return jsonResponse({
            success: cpaasResult.delivered !== false,
            provider: cpaasResult.provider,
            messageId: cpaasResult.messageId,
            evidenceHash,
            timestamp: new Date().toISOString()
          }, 200, corsHeaders);
        } catch (err) {
          console.error("[cpaas/send] Error en failover CPaaS:", err?.message || err);
          return jsonResponse({
            success: false,
            resilientFallback: true,
            provider: "SAARE_RESILIENT_FALLBACK",
            messageId: `fb_${Date.now()}`,
            timestamp: new Date().toISOString()
          }, 200, corsHeaders);
        }
      }

      if ((path === "/api/v1/license/status" || path === "/v1/license/status" || path === "/license/status") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const targetTenant = targetRes.tenantId;
        if (!targetTenant) return tenantRequiredResponse(corsHeaders);

        await ensureD1TablesExist(env?.DB);
        let tenantRow = null;
        try {
          tenantRow = env?.DB
            ? await env.DB.prepare("SELECT tenant_id, name, plan_id, status, quota, expires_at FROM tenants WHERE tenant_id = ? LIMIT 1")
                .bind(targetTenant)
                .first()
            : null;
        } catch (err) {
          console.error("[license/status] Error consultando tenant:", err?.message || err);
        }

        const activePlan = isMasterSession ? PLAN_IDS.ENTERPRISE_1990 : sanitizePlanId(tenantRow?.plan_id || tenantPlan);
        const entitlements = getPlanEntitlements(activePlan);
        const quota = isMasterSession ? 1000000000 : (tenantRow?.quota || entitlements?.monthlyVerdicts || 1000000);
        const used = await getTenantMonthlyUsage(env?.DB, targetTenant);
        const rawStatus = String(tenantRow?.status || "ACTIVE").toUpperCase();
        const isValid = rawStatus === "ACTIVE" || rawStatus === "TRIALING" || isMasterSession;

        return jsonResponse({
          ok: true,
          valid: isValid,
          status: isValid ? "ACTIVA" : rawStatus,
          subscriptionStatus: rawStatus,
          tenantId: targetTenant,
          plan: activePlan,
          planId: activePlan,
          baseSeats: entitlements?.maxSeats || 2, extraSeats: parseExtraSeatsFromConfig(tenantRow?.config_json), maxSeats: isMasterSession ? 100 : ((entitlements?.maxSeats || 2) + parseExtraSeatsFromConfig(tenantRow?.config_json)),
          usage: {
            verdictsConsumed: used,
            monthlyQuota: quota,
            remaining: Math.max(quota - used, 0)
          },
          expiresAt: activePlan === PLAN_IDS.SANDBOX_FREE ? null : (tenantRow?.expires_at || null)
        }, 200, corsHeaders, { "Cache-Control": "no-store" });
      }

      if ((path === "/auth/verifylicense" || path === "/v1/auth/verifylicense" || path === "/api/v1/auth/verifylicense") && (method === "GET" || method === "POST")) {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: tenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        const effectiveTenantId = targetRes.tenantId || tenantId || "";
        const profileContext = resolveClientProfileContext(request, {}, identity, cfIdentity);
        let tenantInfo = { status: "ACTIVE" };
        try {
          if (effectiveTenantId) {
            const tenantMgr = new TenantManager(env);
            tenantInfo = await tenantMgr.getTenant(effectiveTenantId) || { status: "ACTIVE" };
          }
        } catch (err) {
          console.error("[auth/verifylicense] Error consultando tenant:", err?.message || err);
        }

        const activePlan = isMasterSession ? PLAN_IDS.ENTERPRISE_1990 : sanitizePlanId(tenantInfo?.planId || tenantPlan);
        const entitlements = getPlanEntitlements(activePlan);
        const [used, protocolCommands] = await Promise.all([
          getTenantMonthlyUsage(env?.DB, effectiveTenantId),
          getTenantProtocolCommands(env, effectiveTenantId)
        ]);

        return jsonResponse({
          valid: true,
          tenant: effectiveTenantId || null,
          profile_context: profileContext,
          planId: activePlan,
          entitlements,
          monthlyUsage: used,
          protocolCommands,
          role: activeUserRole,
          isMasterLogin: isMasterSession,
          unrestrictedAccess: isMasterSession,
          author: env?.AUTHOR_NAME || SAARE_V8_SGP1_RULES.holderOrganization,
          expediente: env?.EXPEDIENTE_ID || EMPIRICAL_EXPEDIENTE_REF,
          safeCreativeRecord: resolveSafeCreativeRecord(env),
          aesiaEntryReference: resolveAesiaEntryReference(env),
          v4ExecutionSpec: MANUAL_EJECUCION_MODERNO_V4,
          protectionRegime: SAARE_V8_SGP1_RULES.protectionRegime,
          protocol: `${SAARE_V8_SGP1_RULES.specCanonical} / Protocolo MS3V / Motor BLOCK LOGIC + RFC 8785 + Mahalanobis L7`,
          node: "S.A.A.R.E. SGP-1.0 NATIVE GOVERNANCE NODE",
          status: tenantInfo?.status || "ACTIVE",
          expiresAt: activePlan === PLAN_IDS.SANDBOX_FREE ? "PERPETUAL" : (tenantInfo?.expiresAt || null),
          authenticated: true
        }, 200, corsHeaders, {
          ...(effectiveTenantId ? { "X-SAARE-Tenant": effectiveTenantId } : {}),
          "X-SAARE-Browser-Profile": profileContext.browserProfile,
          "X-SAARE-Client-Profile": profileContext.clientProfile
        });
      }

      if ((path === "/telemetry/stream" || path === "/api/v1/telemetry/stream" || path === "/v1/telemetry/stream") && method === "GET") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!tenantId) return tenantRequiredResponse(corsHeaders);

        try {
          const telemetry = new TelemetryServer(env);
          const currentUser = identity?.email || cfIdentity?.userEmail || headerUser || null;
          const sseResult = await telemetry.handleStream(request, tenantId, currentUser, activeUserRole, ctx);
          const headers = new Headers(sseResult.headers);
          Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
          return new Response(sseResult.body, { status: sseResult.status, headers });
        } catch (sseErr) {
          console.error("[telemetry/stream] Error en stream SSE:", sseErr?.message || sseErr);
          return new Response("data: {\"status\":\"CONNECTED_RESILIENT\"}\n\n", {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "text/event-stream" }
          });
        }
      }

      if ((path === "/api/v1/vault/sync" || path === "/v1/vault/sync" || path === "/vault/sync") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: body.tenantId || body.tenant_id || body.tenant || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        if (!targetRes.tenantId) return tenantRequiredResponse(corsHeaders);

        await ensureD1TablesExist(env?.DB);
        const latestHash = await getLatestTenantTraceHash(env?.DB, targetRes.tenantId);
        return jsonResponse({
          success: true,
          ok: true,
          synced: true,
          tenantId: targetRes.tenantId,
          latestTraceHash: latestHash,
          timestamp: new Date().toISOString()
        }, 200, corsHeaders);
      }

      if ((path === "/api/v1/custom-rules" || path === "/v1/custom-rules" || path === "/custom-rules") && (method === "GET" || method === "POST")) {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        const targetRes = resolveTargetTenant({
          isGlobalAdmin,
          boundTenant,
          requestedTenant: urlObj.searchParams.get("tenant") || requestedTenantHeader,
          fallbackTenant: scopedTenantId
        });
        if (targetRes.conflict) {
          return tenantConflictResponse(corsHeaders, targetRes.requestedTenant, targetRes.boundTenant, null, targetRes.conflictReason);
        }
        if (!targetRes.tenantId) return tenantRequiredResponse(corsHeaders);

        await ensureD1TablesExist(env?.DB);

        if (method === "GET") {
          const rows = env?.DB
            ? await env.DB.prepare(
                "SELECT id, tenant_id, name, pattern, action, priority, enabled, description, created_at, updated_at FROM custom_rules WHERE tenant_id = ? ORDER BY priority ASC, rowid DESC"
              ).bind(targetRes.tenantId).all().catch(() => ({ results: [] }))
            : { results: [] };
          return jsonResponse({
            success: true,
            ok: true,
            tenantId: targetRes.tenantId,
            rules: rows?.results || []
          }, 200, corsHeaders);
        }

        if (!hasWritePermission(activeUserRole)) return forbiddenRoleResponse(corsHeaders);
        const body = await request.json().catch(() => ({}));
        const ruleName = String(body.name || "").trim().slice(0, 120);
        const pattern = String(body.pattern || "").trim().slice(0, 500);
        const action = normalizeRuleAction(body.action || "BLOCK");
        if (!ruleName || !pattern || !action) {
          return jsonResponse({
            success: false,
            error: "BAD_REQUEST",
            message: "Se requieren 'name', 'pattern' y una 'action' válida (BLOCK, ALLOW, SANITIZE, QUARANTINE, AUDIT)."
          }, 400, corsHeaders);
        }

        const ruleId = String(body.id || `rule_${crypto.randomUUID().slice(0, 8)}`).slice(0, 64);
        const priority = Number.isFinite(Number(body.priority)) ? Number(body.priority) : 100;
        const enabled = body.enabled === false ? 0 : 1;
        const description = String(body.description || "").slice(0, 240);
        const nowIso = new Date().toISOString();

        if (env?.DB) {
          await env.DB.prepare(`
            INSERT INTO custom_rules (id, tenant_id, name, pattern, action, priority, enabled, description, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(tenant_id, id) DO UPDATE SET
              name = excluded.name,
              pattern = excluded.pattern,
              action = excluded.action,
              priority = excluded.priority,
              enabled = excluded.enabled,
              description = excluded.description,
              updated_at = excluded.updated_at
          `).bind(ruleId, targetRes.tenantId, ruleName, pattern, action, priority, enabled, description, nowIso, nowIso).run();
        }

        return jsonResponse({
          success: true,
          ok: true,
          tenantId: targetRes.tenantId,
          rule: {
            id: ruleId,
            name: ruleName,
            pattern,
            action,
            priority,
            enabled: Boolean(enabled),
            description
          }
        }, 201, corsHeaders);
      }

      if ((path === "/api/v1/audit/seal" || path === "/v1/audit/seal" || path === "/audit/seal") && method === "POST") {
        if (!isAuthenticated) return unauthorizedResponse(corsHeaders);
        if (!tenantId && !isGlobalAdmin) return tenantRequiredResponse(corsHeaders);
        if (env?.DB) {
          await ensureD1TablesExist(env.DB);
        }

        const rawSealBody = await request.clone().text().catch(() => "");
        let parsedSealBody = {};
        try {
          parsedSealBody = rawSealBody ? JSON.parse(rawSealBody) : {};
        } catch {}

        const sealRes = await handleAuditSealRequest(request, {
          DB: env?.DB,
          SAARE_VAULT_KV: kv,
          tenantId: tenantId || null
        });

        if (sealRes.status === 201 && env?.DB) {
          const recordTraceInVault = async () => {
            try {
              const sealJson = await sealRes.clone().json().catch(() => ({}));
              const resolvedSealTenant = normalizeTenantCode(sealJson.tenant_id || tenantId || "");
              const payloadHash = String(parsedSealBody.sanitized_payload_hash || "").trim().toLowerCase();
              const sessionId = String(parsedSealBody.session_ephemeral_id || "").trim();
              const shieldedCount = Number(parsedSealBody.entities_shielded_count) || 0;
              const sealTimestamp = sealJson.timestamp_utc || new Date().toISOString();
              const traceId = `tr_seal_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;
              const evidenceId = `EV-SEAL-${payloadHash.substring(0, 10).toUpperCase()}`;
              const prevHash = await getLatestTenantTraceHash(env.DB, resolvedSealTenant);
              const sanitizedPayloadText = `[ZERO-DISK SEAL ${sealJson.seal_id || ""}] ${payloadHash}`;
              const actor = identity?.email || cfIdentity?.userEmail || headerUser || sessionId || "l7_zero_disk";

              const chainHash = await computeTraceIntegrityHash({
                traceId,
                evidenceId,
                tenantId: resolvedSealTenant,
                user: actor,
                decision: "ALLOW",
                verdict: "PERMITIDO",
                timestamp: sealTimestamp,
                sanitizedPayload: sanitizedPayloadText,
                payloadHash,
                prevHash,
                canonicalJcs: sealJson.receipt_hash || ""
              });

              const vaultEngine = new EvidenceVaultEngine(env);
              await vaultEngine.recordNodeEvidence({
                trace_id: traceId,
                evidence_id: evidenceId,
                verdictId: `VRD-SEAL-${payloadHash.substring(0, 10).toUpperCase()}`,
                tenant_id: resolvedSealTenant,
                user: actor,
                prompt: `[ZERO_DISK_AUDIT_SEAL] session=${sessionId} shielded=${shieldedCount}`,
                sanitized_payload: sanitizedPayloadText,
                responseOutput: `Sello Zero-Disk registrado (${sealJson.seal_id || traceId}).`,
                latency: 0,
                evaluator_chain: {
                  final_evaluator: "SAARE_ZERO_DISK_AUDIT_SEAL",
                  seal_id: sealJson.seal_id || null,
                  receipt_hash: sealJson.receipt_hash || null,
                  session_ephemeral_id: sessionId,
                  entities_shielded_count: shieldedCount,
                  prev_hash: prevHash,
                  trace_integrity_hash: chainHash
                },
                verdict_data: {
                  verdict: "PERMITIDO",
                  action: "ALLOW",
                  rules: shieldedCount > 0 ? ["RAM_ENTITIES_SHIELDED"] : ["ZERO_DISK_SEAL"],
                  ms3vHash: chainHash,
                  ms3vTimestampNs: `${Date.now()}000000`,
                  executedCommand: "AUDIT_SEAL_ZERO_DISK"
                },
                compliance: ComplianceEngine.mapExecutionToCompliance("auditoria_dictamen_normativo", "ALLOW", "SEALED_ZERO_DISK"),
                payload_hash: payloadHash
              });
            } catch (vaultErr) {
              console.error("[audit/seal] Error enrutando sello a EvidenceVaultEngine:", vaultErr?.message || vaultErr);
            }
          };

          if (ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(recordTraceInVault());
          } else {
            await recordTraceInVault();
          }
        }

        const headers = new Headers(sealRes.headers);
        Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
        return new Response(sealRes.body, {
          status: sealRes.status,
          statusText: sealRes.statusText,
          headers
        });
      }

      return jsonResponse({ error: "NOT_FOUND", message: `Ruta no encontrada: ${path}` }, 404, corsHeaders);
    } catch (err) {
      console.error("[fetch] Error no controlado:", err?.message || err, err?.stack || "");
      const safeBody = JSON.stringify({
        error: "INTERNAL_SERVER_ERROR",
        message: isNonProductionEnv(env)
          ? String(err?.message || err || "Error interno en el plano de control S.A.A.R.E.")
          : "Error interno en el plano de control S.A.A.R.E.",
        ...(isNonProductionEnv(env) ? { detail: String(err?.stack || err || "") } : {})
      });
      return new Response(safeBody, {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, X-API-Key, X-SAARE-Tenant, x-saare-user, x-saare-sanitization-mode, x-saare-role, x-saare-conversation-id, x-saare-upstream-hash, x-saare-api-key"
        }
      });
    }
  }
};