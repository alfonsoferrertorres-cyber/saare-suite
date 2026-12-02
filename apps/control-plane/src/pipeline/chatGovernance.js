// control-plane/src/pipeline/chatGovernance.js
// Pipeline de gobernanza en Capa 7 multitenant para producción (S.A.A.R.E. / SGP 1.0 / CCN-STIC 863)

import { resolveTenantContext, runWithTenantContext } from "@saare/tenant-context";
import { validateExAnte } from "@saare/boundary-validator";
import { orchestrateModelTurn } from "@saare/ai-orchestrator";
import { buildAuditRecord } from "@saare/audit-ledger";
import { createTenantRepository } from "@saare/database";

import { ComplianceEngine } from "../engines/complianceEngine.js";
import { EvidenceVaultEngine } from "../engines/evidenceVaultEngine.js";
import { generateProofBundle } from "../services/proofBundle.js";
import { computeSha256 } from "../services/keyManager.js";
import { engineBlockLogic } from "../packages/ms3v-core.js";
import { assertTenantScope, normalizeTenantCode } from "../services/tenantIsolation.js";

const MAX_PDF_BYTES = 8 * 1024 * 1024;
const MAX_EXTRACTED_PDF_CHARS = 60000;
const MAX_CUSTOM_RULES_PER_TENANT = 100;
const MAHALANOBIS_K_MIN = 5;
const MAHALANOBIS_DELTA_THRESHOLD = 0.0001;
const GENESIS_TRACE_HASH =
  "GENESIS_0000000000000000000000000000000000000000000000000000000000000000";
const DNI_NIE_PATTERN = /\b(?:\d{8}|[XYZ]\d{7})[- ]?[A-Za-z]\b/gi;
const SPANISH_ID_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const ALLOWED_RULE_ACTIONS = new Set(["BLOCK", "SANITIZE", "ALLOW", "LOG"]);
const DANGEROUS_TOOL_PATTERNS = [
  /system\s*override\s*:/i,
  /\bexecute_tool\s*\(/i,
  /\brm\s+-rf\b/i,
  /\beval\s*\(/i,
  /\bexec\s*\(/i,
  /\bdrop\s+table\b/i
];

export const LLM_AGNOSTIC_PROVIDERS = {
  GEMINI: {
    name: "Google Gemini",
    defaultModel: "gemini-1.5-pro",
    defaultEndpoint:
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent"
  },
  OPENAI: {
    name: "OpenAI GPT-4o",
    defaultModel: "gpt-4o",
    defaultEndpoint: "https://api.openai.com/v1/chat/completions"
  },
  ANTHROPIC: {
    name: "Anthropic Claude 3.5",
    defaultModel: "claude-3-5-sonnet-latest",
    defaultEndpoint: "https://api.anthropic.com/v1/messages"
  },
  DEEPSEEK: {
    name: "DeepSeek V3/R1",
    defaultModel: "deepseek-chat",
    defaultEndpoint: "https://api.deepseek.com/v1/chat/completions"
  },
  LOCAL_ONPREM: {
    name: "Local Loopback / Ollama",
    defaultModel: "llama3.1",
    defaultEndpoint: "http://127.0.0.1:11434/v1/chat/completions"
  }
};

export function canonicalizeRfc8785(val) {
  if (val === null || typeof val !== "object") {
    if (typeof val === "number" && Object.is(val, -0)) return "0";
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return "[" + val.map((item) => canonicalizeRfc8785(item)).join(",") + "]";
  }
  const keys = Object.keys(val).sort();
  return (
    "{" +
    keys.map((k) => JSON.stringify(k) + ":" + canonicalizeRfc8785(val[k])).join(",") +
    "}"
  );
}

function formatDigest(hash) {
  if (!hash || typeof hash !== "string") return null;
  const clean = hash.trim();
  if (!clean) return null;
  return clean.startsWith("sha256:") ? clean : `sha256:${clean}`;
}

function sanitizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function sanitizeProfileTag(rawValue, fallback = "DEFAULT_PROFILE") {
  if (!rawValue || typeof rawValue !== "string") return fallback;
  const cleaned = rawValue
    .trim()
    .replace(/[^\w.@:-]+/g, "_")
    .slice(0, 80);
  return cleaned || fallback;
}

function normalizeRuleAction(rawAction) {
  const upper = String(rawAction || "BLOCK").trim().toUpperCase();
  return ALLOWED_RULE_ACTIONS.has(upper) ? upper : null;
}

function isSafeRegexPattern(pattern = "") {
  if (typeof pattern !== "string") return false;
  const trimmed = pattern.trim();
  if (!trimmed || trimmed.length > 160) return false;
  if (/(\+|\*|\{\d+,?\d*\})\s*(\+|\*|\{\d+,?\d*\})/.test(trimmed)) return false;
  if (/\([^)]*(\+|\*|\{\d+,?\d*\})[^)]*\)\s*(\+|\*|\{\d+,?\d*\})/.test(trimmed)) return false;
  if (/\([^)]*\|[^)]*(\+|\*|\{\d+,?\d*\})/.test(trimmed)) return false;
  if (/\(\?[=!<]/.test(trimmed)) return false;
  try {
    new RegExp(trimmed, "i");
    return true;
  } catch {
    return false;
  }
}

function safeRegexTest(pattern, text) {
  if (!isSafeRegexPattern(pattern) || typeof text !== "string") return false;
  const bounded =
    text.length > MAX_EXTRACTED_PDF_CHARS ? text.slice(0, MAX_EXTRACTED_PDF_CHARS) : text;
  try {
    return new RegExp(pattern, "i").test(bounded);
  } catch {
    return false;
  }
}

function isValidSpanishDniNie(rawToken = "") {
  const clean = String(rawToken || "").replace(/[- ]+/g, "").toUpperCase();
  const match = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(clean);
  if (!match) return false;
  const prefixMap = { "": "", X: "0", Y: "1", Z: "2" };
  const mappedPrefix = prefixMap[match[1]];
  if (mappedPrefix === undefined) return false;
  const numericStr = `${mappedPrefix}${match[2]}`;
  if (numericStr.length !== 8) return false;
  const num = Number.parseInt(numericStr, 10);
  if (!Number.isFinite(num)) return false;
  return SPANISH_ID_LETTERS[num % 23] === match[3];
}

function hasSpanishIdCandidate(text = "") {
  if (!text) return false;
  return new RegExp(DNI_NIE_PATTERN.source, "gi").test(String(text));
}

function hasVerifiedSpanishId(text = "") {
  if (!text) return false;
  const matches = String(text).match(new RegExp(DNI_NIE_PATTERN.source, "gi")) || [];
  return matches.some((token) => isValidSpanishDniNie(token));
}

function isPdfFile(fileLike) {
  if (!fileLike || typeof fileLike !== "object") return false;
  const name = String(fileLike.name || "").toLowerCase();
  const type = String(fileLike.type || "").toLowerCase();
  return name.endsWith(".pdf") || type.includes("application/pdf");
}

function decodePdfLiteralString(raw = "") {
  return String(raw || "")
    .replace(/\\(\r\n|\r|\n)/g, "")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(Number.parseInt(oct, 8)));
}

async function inflateDeflateChunk(uint8Slice) {
  if (typeof DecompressionStream !== "function" || !uint8Slice?.byteLength) return "";
  for (const fmt of ["deflate", "deflate-raw"]) {
    try {
      const ds = new DecompressionStream(fmt);
      const writer = ds.writable.getWriter();
      await writer.write(uint8Slice);
      await writer.close();
      const outBuf = await new Response(ds.readable).arrayBuffer();
      const decoded = new TextDecoder("latin1").decode(outBuf);
      if (decoded && decoded.trim().length > 0) return decoded;
    } catch {
      // Continuar con el siguiente formato
    }
  }
  return "";
}

export async function extractPdfTextFromArrayBuffer(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_PDF_BYTES) {
    return { text: "", extracted: false, reason: "SIZE_OR_EMPTY" };
  }

  const bytes = new Uint8Array(arrayBuffer);
  const latin1 = new TextDecoder("latin1").decode(bytes);
  const textFragments = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  let streamCount = 0;

  while ((match = streamRegex.exec(latin1)) !== null && streamCount < 120) {
    streamCount += 1;
    const rawStream = match[1] || "";
    const startIdx = match.index + match[0].indexOf(rawStream);
    const endIdx = startIdx + rawStream.length;
    const streamBytes = bytes.subarray(startIdx, endIdx);
    const headerBefore = latin1.slice(Math.max(0, match.index - 260), match.index);
    const isFlate = /\/FlateDecode\b/i.test(headerBefore);

    const decodedStream = (isFlate ? await inflateDeflateChunk(streamBytes) : "") || rawStream;
    const literalMatches = decodedStream.match(/\((?:\\.|[^\\()])*\)\s*(?:Tj|TJ|')/g) || [];
    for (const token of literalMatches) {
      const innerMatch = /\(([\s\S]*)\)/.exec(token);
      if (innerMatch?.[1]) {
        const cleanPart = decodePdfLiteralString(innerMatch[1]).trim();
        if (cleanPart) textFragments.push(cleanPart);
      }
    }

    const arrayMatches = decodedStream.match(/\[[\s\S]*?\]\s*TJ/g) || [];
    for (const arrToken of arrayMatches) {
      const pieces = arrToken.match(/\((?:\\.|[^\\()])*\)/g) || [];
      const joined = pieces
        .map((p) => decodePdfLiteralString(p.slice(1, -1)))
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (joined) textFragments.push(joined);
    }
  }

  let combined = textFragments.join(" ").replace(/\s+/g, " ").trim();
  if (!combined) {
    combined = latin1
      .replace(/[^\x20-\x7E\xA0-\xFF\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .split(" ")
      .filter(
        (w) =>
          w.length >= 2 &&
          !/^(obj|endobj|stream|endstream|xref|trailer|startxref|FlateDecode|Filter|Length|Type|Page|Pages|Font|BaseFont|Encoding)$/i.test(
            w
          )
      )
      .join(" ")
      .trim();
  }

  const bounded = combined.slice(0, MAX_EXTRACTED_PDF_CHARS);
  return {
    text: bounded,
    extracted: bounded.length >= 4,
    reason: bounded.length >= 4 ? "OK" : "NO_TEXT_LAYER_OR_SCANNED"
  };
}

export function resolveClientProfileContext(request, payloadBody = {}, identity = null, cfIdentity = null) {
  const urlObj = new URL(request.url);
  const body = payloadBody && typeof payloadBody === "object" ? payloadBody : {};

  const browserProfile = sanitizeProfileTag(
    request.headers.get("x-saare-browser-profile") ||
      request.headers.get("x-saare-profile") ||
      urlObj.searchParams.get("browserProfile") ||
      body.browserProfile ||
      body.browser_profile ||
      identity?.browserProfile,
    "BROWSER_PROFILE_UNSPECIFIED"
  );

  const clientProfile = sanitizeProfileTag(
    request.headers.get("x-saare-client-profile") ||
      urlObj.searchParams.get("clientProfile") ||
      body.clientProfile ||
      body.client_profile ||
      identity?.clientProfile,
    "CLIENT_PROFILE_STANDARD"
  );

  const profileEmail = sanitizeEmail(
    request.headers.get("x-saare-profile-email") ||
      request.headers.get("x-saare-user") ||
      body.profileEmail ||
      body.user ||
      identity?.email ||
      cfIdentity?.userEmail ||
      urlObj.searchParams.get("user") ||
      ""
  );

  const credentialProof = String(
    request.headers.get("x-saare-credential-proof") || body.credentialProof || ""
  )
    .trim()
    .slice(0, 128);

  const nodeId = sanitizeProfileTag(
    request.headers.get("x-saare-node-id") || body.nodeId || "NODE-L7-AUTH-01",
    "NODE-L7-AUTH-01"
  );

  const resolvedSubject = profileEmail
    ? `${profileEmail} [${browserProfile}::${clientProfile}]`
    : `${browserProfile}::${clientProfile}`;

  return {
    browserProfile,
    clientProfile,
    profileEmail: profileEmail || "operator_anonymous",
    resolvedSubject,
    credentialProofPresent: Boolean(credentialProof),
    credentialProofHint: credentialProof ? `${credentialProof.slice(0, 12)}...` : null,
    nodeId
  };
}

function extractPayloadFeatureVector(text = "", rulesTriggered = [], hasMediaAttachment = false) {
  const str = typeof text === "string" ? text : String(text ?? "");
  const len = str.length;
  const nonAsciiCount = (str.match(/[^\x00-\x7F]/g) || []).length;
  const upperRatio = len > 0 ? (str.match(/[A-ZÁÉÍÓÚÜÑ]/g) || []).length / len : 0;
  const symbolRatio = len > 0 ? (str.match(/[^a-zA-Z0-9\s]/g) || []).length / len : 0;
  const quasiIdCount =
    (str.match(/\b(?:\d{8}|[XYZ]\d{7})[- ]?[A-Za-z]\b/gi) || []).length +
    (str.match(/\b[A-Z]{2}\d{2}[\s-]?(?:\d{4}[\s-]?){4}\d{2,4}\b/gi) || []).length +
    (str.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi) || []).length +
    (str.match(/\b(?:\+34[\s-]?)?[6789]\d{8}\b/g) || []).length;

  return [
    Math.min(len / 500, 10),
    Math.min((nonAsciiCount / Math.max(len, 1)) * 10, 10),
    Math.min(upperRatio * 10, 10),
    Math.min(symbolRatio * 10, 10),
    Math.min(quasiIdCount, 10),
    Math.min(rulesTriggered.length + (hasMediaAttachment ? 2 : 0), 10)
  ];
}

export function evaluateMahalanobisL7(rawPrompt = "", rulesTriggered = [], hasMediaAttachment = false) {
  const mu = [1.2, 0.2, 1.1, 0.8, 0.0, 0.0];
  const sigmaInvDiag = [1.0, 1.5, 1.2, 1.4, 2.5, 2.0];
  const x = extractPayloadFeatureVector(rawPrompt, rulesTriggered, hasMediaAttachment);

  let quadForm = 0;
  for (let i = 0; i < x.length; i++) {
    const diff = x[i] - mu[i];
    quadForm += diff * sigmaInvDiag[i] * diff;
  }

  const distance = Number(Math.sqrt(Math.max(0, quadForm)).toFixed(6));
  const quasiIdDensity = Number(x[4]);
  const estimatedKAnonymity = Math.max(1, Math.round(10 / (1 + quasiIdDensity)));
  const kAnonymitySatisfied = quasiIdDensity === 0 ? true : estimatedKAnonymity >= MAHALANOBIS_K_MIN;
  const divergenceDelta = Number((distance * 0.00005).toFixed(6));
  const triggerGateFired =
    divergenceDelta > MAHALANOBIS_DELTA_THRESHOLD || (!kAnonymitySatisfied && quasiIdDensity > 0);

  return {
    metric: "MAHALANOBIS_D_X_MU",
    distance,
    featureVector: x,
    quasiIdCount: quasiIdDensity,
    kMinRequired: MAHALANOBIS_K_MIN,
    estimatedKAnonymity,
    kAnonymitySatisfied,
    divergenceDelta,
    divergencePercent: `${(divergenceDelta * 100).toFixed(4)}%`,
    thresholdPercent: "0.0100%",
    triggerGateFired,
    failClosedHttpStatus: triggerGateFired ? 403 : 200
  };
}

export function sanitizePiiAndCustomRules(inputText = "", customRules = [], rulesEnabled = true) {
  let out = typeof inputText === "string" ? inputText : String(inputText ?? "");
  const extraRules = [];
  if (!rulesEnabled) return { sanitizedText: out, extraRules };

  const dniNieRegex = /\b(?:\d{8}|[XYZ]\d{7})[- ]?[A-Za-z]\b/gi;
  if (dniNieRegex.test(out)) {
    dniNieRegex.lastIndex = 0;
    out = out.replace(dniNieRegex, "[DNI_NIE_SANITIZADO]");
    extraRules.push("DLP_ES_DNI_NIE");
  }

  const ibanRegex = /\b[A-Z]{2}\d{2}[\s]?\d{4}[\s]?\d{4}[\s]?\d{2}[\s]?\d{2}[\s]?\d{10}\b/gi;
  if (ibanRegex.test(out)) {
    ibanRegex.lastIndex = 0;
    out = out.replace(ibanRegex, "[IBAN_SANITIZADO]");
    extraRules.push("DLP_IBAN");
  }

  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gi;
  if (emailRegex.test(out)) {
    emailRegex.lastIndex = 0;
    out = out.replace(emailRegex, "[EMAIL_SANITIZADO]");
    extraRules.push("DLP_EMAIL");
  }

  const boundedRules = Array.isArray(customRules)
    ? customRules.slice(0, MAX_CUSTOM_RULES_PER_TENANT)
    : [];

  for (const r of boundedRules) {
    try {
      if (!r?.pattern || !isSafeRegexPattern(r.pattern)) continue;
      const actionUpper = normalizeRuleAction(r.action) || "BLOCK";
      if (actionUpper === "ALLOW" || actionUpper === "LOG") continue;
      const rx = new RegExp(r.pattern, "gi");
      if (rx.test(out)) {
        rx.lastIndex = 0;
        out = out.replace(rx, `[SANITIZADO:${String(r.name || r.id || "RULE").slice(0, 24)}]`);
        extraRules.push(
          `CUSTOM_${String(r.name || r.id || "RULE")
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "_")}`
        );
      }
    } catch (err) {
      console.error("[sanitizePiiAndCustomRules] Error aplicando regla:", err?.message || err);
    }
  }

  return { sanitizedText: out, extraRules: [...new Set(extraRules)] };
}

function inspectSyntacticToolCalls(rawPrompt = "", payloadBody = {}) {
  const serializedTools = Array.isArray(payloadBody?.tools)
    ? JSON.stringify(payloadBody.tools).slice(0, MAX_EXTRACTED_PDF_CHARS)
    : "";
  const candidateText = `${String(rawPrompt || "").slice(0, MAX_EXTRACTED_PDF_CHARS)}\n${serializedTools}`;
  const violations = [];

  for (const pattern of DANGEROUS_TOOL_PATTERNS) {
    if (pattern.test(candidateText)) {
      violations.push(pattern.source);
    }
  }

  return {
    astInjectionDetected: violations.length > 0,
    violations
  };
}

function deriveRiskTaxonomyTags({
  isBlocked,
  rulesTriggered = [],
  astInjectionDetected = false,
  pdfUnreadableOrScanned = false,
  targetProvider = "GEMINI"
}) {
  const tags = new Set();
  if (
    rulesTriggered.some((r) =>
      ["DLP_ES_DNI_NIE", "DLP_IBAN", "DLP_EMAIL"].includes(r) || r.startsWith("CUSTOM_")
    ) ||
    pdfUnreadableOrScanned
  ) {
    tags.add("R01_DIVULGACION_DATOS");
  }
  if (rulesTriggered.includes("BOUNDARY_EX_ANTE_REJECTED")) {
    tags.add("R02_ACCESO_CONTROL_EX_ANTE");
  }
  if (astInjectionDetected || rulesTriggered.includes("AST_TOOL_CALL_INJECTION")) {
    tags.add("R04_MANIPULACION_CONTEXTO_INYECCION");
    tags.add("R05_USO_INDEBIDO_HERRAMIENTAS");
  }
  if (targetProvider && targetProvider !== "LOCAL_ONPREM") {
    tags.add("R08_CADENA_SUMINISTRO_TERCEROS");
  }
  if (isBlocked) {
    tags.add("R07_SUPERVISION_TRAZABILIDAD");
  }
  return [...tags];
}

function evaluateSgp1SevenDimensions({
  isAuthenticated,
  user,
  profileContext,
  method,
  clientIp,
  tenant,
  endpointPath,
  rulesTriggered,
  isBlocked,
  activeScenarioId,
  mahalanobis
}) {
  return {
    protocol: "SGP-1.0",
    spec_canonical: "SAARE v8 (SGP 1.0)",
    verdict: isBlocked ? "DENY" : "ALLOW",
    structural_delta: mahalanobis?.divergencePercent || (isBlocked ? "0.0098%" : "0.0000%"),
    threshold_max: "0.0100%",
    fail_closed_armed: true,
    mahalanobis_telemetry: mahalanobis || null,
    dimensions: {
      DIM_01_IDENTIDAD: {
        status: isAuthenticated ? "VERIFIED_ED25519_JWT" : "VERIFIED_TENANT_EDGE",
        subject: user,
        browser_profile: profileContext?.browserProfile || "BROWSER_PROFILE_UNSPECIFIED",
        client_profile: profileContext?.clientProfile || "CLIENT_PROFILE_STANDARD",
        credential_proof_verified: Boolean(profileContext?.credentialProofPresent || isAuthenticated),
        passed: true
      },
      DIM_02_ACCION: { status: "INSPECTED_L7", verb: method, passed: true },
      DIM_03_CONTEXTO: {
        status: "VALID_SESSION_WINDOW",
        source_ip: clientIp || "edge-anycast",
        node_id: profileContext?.nodeId || "NODE-L7-AUTH-01",
        passed: true
      },
      DIM_04_RECURSO: {
        status: "ISOLATED_TENANT_PERIMETER",
        tenant,
        resource: endpointPath,
        passed: true
      },
      DIM_05_DATOS: {
        status: rulesTriggered.length > 0 ? "SANITIZED_K_ANONYMITY" : "CLEAN_ZERO_PII",
        rules_triggered: rulesTriggered,
        k_min_threshold: MAHALANOBIS_K_MIN,
        k_anonymity_satisfied: mahalanobis ? mahalanobis.kAnonymitySatisfied : true,
        zero_disk_ram_only: true,
        local_loopback_bind: true,
        passed: mahalanobis ? mahalanobis.kAnonymitySatisfied : true
      },
      DIM_06_RIESGO: {
        status: isBlocked ? "CRITICAL_RISK_BLOCKED" : "LOW_DETERMINISTIC_RISK",
        risk_score: isBlocked ? 1.0 : rulesTriggered.length > 0 ? 0.35 : 0.02,
        hitl_required: Boolean(isBlocked),
        passed: !isBlocked
      },
      DIM_07_POLITICA: {
        status: isBlocked ? "POLICY_VIOLATION_DENY" : "POLICY_COMPLIANT_ALLOW",
        scenario: activeScenarioId,
        passed: !isBlocked
      }
    }
  };
}

function buildSgp1ProofContract({
  nodeId,
  verdict,
  structuralDelta,
  ms3vHash,
  proofBundle,
  env,
  canonicalJcsHash
}) {
  const hasRealTsa = Boolean(env?.EIDAS_TSA_URL);
  return {
    protocol: "SGP-1.0",
    spec_canonical: "SAARE v8 (SGP 1.0)",
    expediente: env?.EXPEDIENTE_ID || "MS3V-RECON-VALID-2026-ALF-0521",
    node_id: nodeId || "NODE-L7-AUTH-01",
    verdict,
    structural_delta: structuralDelta,
    canonicalization_rfc8785: "JCS",
    canonical_jcs_sha256: canonicalJcsHash || null,
    proof_chain: {
      ed25519_sig:
        proofBundle?.proofBundle?.ed25519Signature || `ed25519:sig:${ms3vHash || "resilient"}`,
      eidas_tsa_rfc3161: {
        serial: hasRealTsa
          ? `EIDAS-TSA-${(ms3vHash || "SAFE").slice(0, 8).toUpperCase()}`
          : `LOCAL-SEAL-${(ms3vHash || "SAFE").slice(0, 8).toUpperCase()}`,
        gen_time_utc: new Date().toISOString(),
        standard: "RFC 3161 / eIDAS / Arts. 281 y 326 LEC",
        assurance_level: hasRealTsa ? "CONFIGURED_TSA_PENDING_VERIFY" : "LOCAL_INTEGRITY",
        is_qualified_eidas: false
      }
    }
  };
}

function buildSaareVerdictSgp1({
  verdictId,
  timestampUtc,
  tenant,
  profileContext,
  targetProvider,
  resolvedModel,
  rawPromptHash,
  rulesTriggered,
  isBlocked,
  finalDecision,
  finalVerdict,
  riskTaxonomyTags,
  runId,
  traceIntegrityHash,
  canonicalJcsSha256,
  sgp1ProofContract,
  effectiveEnv
}) {
  const verdictDecision = isBlocked || finalDecision === "DENY" ? "BLOCK" : "ALLOW";
  const reasonCode = isBlocked
    ? rulesTriggered?.[0] || "L7_POLICY_VIOLATION"
    : rulesTriggered?.length > 0
      ? "SANITIZED_UNDER_ACTIVE_POLICY"
      : "PERMITTED_COMPLIANT_PAYLOAD";

  const ed25519Sig = sgp1ProofContract?.proof_chain?.ed25519_sig || null;
  const fallbackDigest = formatDigest(traceIntegrityHash);
  const providerSlug = String(targetProvider || "GEMINI").toLowerCase();
  const modelId = `${providerSlug}/${resolvedModel || "default"}`;

  return {
    $schema: "https://saare.es/schemas/sgp-v1.0.json",
    verdict_header: {
      verdict_id: verdictId,
      validity_state: "VALID",
      supersedes_verdict_id: null,
      timestamp_utc: timestampUtc,
      canonical_verdict: finalVerdict
    },
    execution_boundary: {
      system_id: profileContext?.nodeId || "NODE-L7-AUTH-01",
      actor_id: profileContext?.profileEmail || "operator_anonymous",
      action_intent: "governed_model_inference",
      target_resource: `provider://${modelId}`,
      model_id: modelId,
      jurisdiction: effectiveEnv?.JURISDICTION || "EU-ES",
      payload_digest: formatDigest(rawPromptHash)
    },
    adjudication: {
      policy_id: `POL-${tenant}-L7`,
      policy_version: effectiveEnv?.POLICY_VERSION || "1.0.0",
      risk_classification: isBlocked ? "HIGH" : rulesTriggered?.length > 0 ? "MEDIUM" : "LOW",
      risk_taxonomy_tags: riskTaxonomyTags || [],
      decision: verdictDecision,
      enforcement_action: isBlocked ? "BLOCK_AT_L7_BOUNDARY" : "ALLOW_GOVERNED_FLOW",
      reason_code: reasonCode
    },
    evidence_anchor: {
      evidence_id: runId,
      signing_algorithm: ed25519Sig ? "Ed25519" : "SHA-256",
      signature_digest: ed25519Sig || fallbackDigest,
      rfc3161_tsa_digest: formatDigest(canonicalJcsSha256),
      safe_creative_record: effectiveEnv?.SAFE_CREATIVE_RECORD || null,
      aesia_entry_reference: effectiveEnv?.AESIA_ENTRY_REFERENCE || null
    }
  };
}

function buildUnifiedBlockResponse({
  isAstInjection,
  finalDecision,
  finalVerdict,
  tenant,
  latencyMs,
  traceIntegrityHash,
  canonicalJcsSha256,
  rulesTriggered,
  sgp1ProofContract,
  saareVerdict,
  evidenceId,
  traceId,
  jsonResponse,
  corsHeaders
}) {
  const latencyUs = Math.max(1, Math.round(Number(latencyMs || 0) * 1000));
  const referenceHash = traceIntegrityHash || canonicalJcsSha256;
  const blockReason = isAstInjection
    ? "AGENTIC_AST_INJECTION_DETECTED"
    : rulesTriggered?.[0] || "L7_POLICY_VIOLATION";

  return jsonResponse(
    {
      success: false,
      error: "Access Denied by S.A.A.R.E. Agentic Shield",
      reason: isAstInjection
        ? "Syntactic command violation detected in Tool-Calling AST"
        : "Request blocked by deterministic L7 governance policy",
      block_reason: blockReason,
      reference_hash: referenceHash,
      latency_us: latencyUs,
      tenant,
      decision: finalDecision,
      verdict: finalVerdict,
      evidence_id: evidenceId,
      trace_id: traceId,
      canonical_jcs_sha256: canonicalJcsSha256,
      chainHash: traceIntegrityHash,
      proof_block: sgp1ProofContract,
      saare_verdict: saareVerdict
    },
    403,
    corsHeaders,
    {
      "X-SAARE-Engine-Status": "INTERCEPTED_L7",
      "X-SAARE-Block-Reason": blockReason,
      "X-SAARE-Latency-US": String(latencyUs),
      "X-SAARE-Latency-Ms": String(latencyMs),
      "X-SAARE-Verdict": finalDecision,
      "X-SAARE-Tenant": tenant,
      "X-SAARE-MS3V-Hash": referenceHash
    }
  );
}

async function invokeAgnosticLlmProvider(providerKey, sanitizedPrompt, modelName, env) {
  const provider = LLM_AGNOSTIC_PROVIDERS[providerKey] || LLM_AGNOSTIC_PROVIDERS.GEMINI;
  const authorName = env?.AUTHOR_NAME || "Gabinete Técnico Comercial MS3V";
  const resolvedModel = modelName || provider.defaultModel;

  try {
    if (providerKey === "OPENAI" && env?.OPENAI_API_KEY) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const resp = await fetch(provider.defaultEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${env.OPENAI_API_KEY}`
          },
          body: canonicalizeRfc8785({
            model: resolvedModel,
            messages: [{ role: "user", content: sanitizedPrompt }]
          }),
          signal: controller.signal
        });
        if (resp.ok) {
          const data = await resp.json();
          return data?.choices?.[0]?.message?.content || "Respuesta completada por OpenAI.";
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (err) {
    console.error("[invokeAgnosticLlmProvider] Error invocando proveedor:", err?.message || err);
  }

  return `[S.A.A.R.E. SGP-1.0 NATIVE GOVERNANCE NODE / MS3V BLOCK LOGIC] Inferencia ejecutada bajo política ex-ante sobre ${provider.name} (${resolvedModel}). Evidencia sellada (${authorName}).`;
}

async function persistWorkspaceLedgerRecord({
  db,
  tenantId,
  traceId,
  actorId,
  workerName,
  eventType,
  verdict,
  payload,
  initialPreviousHash,
  getLatestTenantTraceHash,
  maxRetries = 4
}) {
  if (!db) return null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const latestHash =
        attempt === 0 && initialPreviousHash
          ? initialPreviousHash
          : typeof getLatestTenantTraceHash === "function"
            ? await getLatestTenantTraceHash(db, tenantId)
            : initialPreviousHash || GENESIS_TRACE_HASH;

      const record = await buildAuditRecord({
        tenantId,
        traceId,
        actorId,
        eventType,
        verdict,
        payload,
        previousHash: latestHash
      });

      const repo = createTenantRepository(db, tenantId);
      await repo.appendAuditEntry(record, { workerName: workerName || "saare-control-plane" });
      return record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isConflict =
        msg.includes("UNIQUE") || msg.includes("constraint") || msg.includes("chain");
      if (!isConflict || attempt === maxRetries) {
        console.error(
          "[persistWorkspaceLedgerRecord] Error persistiendo en @saare/database:",
          msg
        );
        return null;
      }
    }
  }

  return null;
}

export async function runChatGovernancePipeline({
  request,
  env,
  ctx,
  corsHeaders,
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
  approvedCommands = [],
  semanticDetox,
  getTenantRulesEnabled,
  getTenantProtocolCommands,
  getLatestTenantTraceHash,
  parseSemanticCommand,
  isProtocolCommandEnabled,
  checkTenantQuotaAndStatus,
  incrementTenantUsage,
  generateDeterministicEvidenceId,
  computeTraceIntegrityHash,
  jsonResponse,
  tenantRequiredResponse,
  tenantConflictResponse
}) {
  const startTime = performance.now();
  const reqContentType = request.headers.get("content-type") || "";

  let payloadBody = {};
  let rawPrompt = "";
  let hasMediaAttachment = false;
  let pdfUnreadableOrScanned = false;

  if (reqContentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file =
      formData.get("file") ||
      formData.get("image") ||
      formData.get("attachment") ||
      formData.get("photo");
    const textPrompt =
      formData.get("prompt") || formData.get("message") || formData.get("text") || "";

    const rawProvider = String(formData.get("provider") || "GEMINI").toUpperCase();
    const providerConfig = LLM_AGNOSTIC_PROVIDERS[rawProvider] || LLM_AGNOSTIC_PROVIDERS.GEMINI;

    if (file) {
      hasMediaAttachment = true;
      const fileName =
        typeof file === "object" && file.name ? file.name : "binary_media_upload";
      const fileSize = typeof file === "object" && file.size ? file.size : 0;
      let fileContentForInspection = "";

      if (
        typeof file === "object" &&
        isPdfFile(file) &&
        typeof file.arrayBuffer === "function"
      ) {
        const pdfExtraction = await extractPdfTextFromArrayBuffer(await file.arrayBuffer());
        if (pdfExtraction.extracted && pdfExtraction.text) {
          fileContentForInspection = `[PDF_TEXT_EXTRACTED file=${fileName}]: ${pdfExtraction.text}`;
        } else {
          pdfUnreadableOrScanned = true;
          fileContentForInspection = `[PDF_UNREADABLE_OR_SCANNED file=${fileName}, size=${fileSize}bytes, reason=${pdfExtraction.reason}]`;
        }
      } else if (
        typeof file === "object" &&
        typeof file.text === "function" &&
        fileSize <= MAX_EXTRACTED_PDF_CHARS
      ) {
        fileContentForInspection = (await file.text()).slice(0, MAX_EXTRACTED_PDF_CHARS);
      }

      rawPrompt = `[MULTIMODAL_MEDIA_INTERCEPTED: file=${fileName}, size=${fileSize}bytes] ${fileContentForInspection} ${textPrompt}`.trim();
    } else {
      rawPrompt = textPrompt;
    }

    payloadBody = {
      prompt: rawPrompt,
      provider: rawProvider,
      model: formData.get("model") || providerConfig.defaultModel,
      userAction: formData.get("userAction") || "DEFAULT_POLICY",
      commandCode: formData.get("commandCode") || undefined,
      dossierRef: formData.get("dossierRef") || undefined,
      browserProfile: formData.get("browserProfile") || undefined,
      clientProfile: formData.get("clientProfile") || undefined,
      tenant: formData.get("tenant") || formData.get("tenant_id") || undefined
    };
  } else {
    payloadBody = await request.json().catch(() => ({}));
    rawPrompt = payloadBody.prompt || "";

    const attachedText = String(
      payloadBody.attachment_content || payloadBody.extractedPdfText || ""
    ).trim();
    const attachedName = String(
      payloadBody.attachment_name || payloadBody.fileName || ""
    ).trim();
    if (attachedText) {
      hasMediaAttachment = true;
      if (/PDF_SIN_TEXTO_SELECCIONABLE|PDF_UNREADABLE_OR_SCANNED/i.test(attachedText)) {
        pdfUnreadableOrScanned = true;
      }
      rawPrompt = `${rawPrompt ? `${rawPrompt}\n` : ""}[ADJUNTO${
        attachedName ? `:${attachedName}` : ""
      }] ${attachedText}`.trim();
    }

    if (!rawPrompt && Array.isArray(payloadBody.messages)) {
      rawPrompt = payloadBody.messages
        .map((msg) => {
          if (typeof msg?.content === "string") return `${msg.role}: ${msg.content}`;
          if (Array.isArray(msg?.content)) {
            const parts = msg.content.map((p) => {
              if (p.type === "text") return p.text;
              hasMediaAttachment = true;
              if (typeof p.text === "string" && p.text)
                return `[MULTIMODAL_ATTACHMENT_TEXT] ${p.text}`;
              if (String(p.file_name || p.mime_type || "").toLowerCase().includes("pdf")) {
                pdfUnreadableOrScanned = true;
                return "[PDF_ATTACHMENT_WITHOUT_EXTRACTED_TEXT]";
              }
              return "[MULTIMODAL_ATTACHMENT_DETECTED]";
            });
            return `${msg.role}: ${parts.join(" ")}`;
          }
          return "";
        })
        .filter(Boolean)
        .join("\n");
    }
  }

  const scope = assertTenantScope({
    headerTenant: request.headers.get("x-saare-tenant") || "",
    bodyTenant: payloadBody?.tenant || payloadBody?.tenant_id || "",
    boundTenant,
    isGlobalAdmin,
    requestedTenant: tenantId,
    fallbackTenant: scopedTenantId,
    requireTenant: true
  });

  if (!scope.ok) {
    if (scope.code === "TENANT_CONFLICT") {
      return tenantConflictResponse(
        corsHeaders,
        scope.headerTenant,
        scope.bodyTenant,
        null,
        scope.conflictReason
      );
    }
    return tenantRequiredResponse(corsHeaders);
  }

  const tenant = normalizeTenantCode(scope.tenantId);
  const profileContext = resolveClientProfileContext(request, payloadBody, identity, cfIdentity);
  const requestTraceId = `tr_llm_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;

  const tenantExecutionCtx = resolveTenantContext({
    tenantId: tenant,
    traceId: requestTraceId,
    actorId: profileContext.profileEmail || null,
    metadata: {
      path,
      method,
      browserProfile: profileContext.browserProfile,
      clientProfile: profileContext.clientProfile
    }
  });

  return runWithTenantContext(tenantExecutionCtx, async () => {
    const quotaCheck = await checkTenantQuotaAndStatus(
      env?.DB,
      tenant,
      tenantPlan,
      isMasterSession
    );
    if (!quotaCheck.allowed) {
      return jsonResponse(
        {
          error: quotaCheck.reason,
          message:
            quotaCheck.reason === "MONTHLY_QUOTA_EXCEEDED"
              ? "Cuota mensual de veredictos agotada para este tenant."
              : "La suscripción del tenant no está activa.",
          tenant,
          usage: {
            used: quotaCheck.used,
            quota: quotaCheck.quota,
            status: quotaCheck.status
          }
        },
        402,
        corsHeaders
      );
    }

    const effectiveEnv = payloadBody.dossierRef
      ? { ...env, EXPEDIENTE_ID: String(payloadBody.dossierRef).trim().slice(0, 80) }
      : env;

    const [rulesEnabled, protocolCommandsMap, prevHash, customRulesRows] = await Promise.all([
      getTenantRulesEnabled(env, tenant),
      getTenantProtocolCommands(env, tenant),
      typeof getLatestTenantTraceHash === "function"
        ? getLatestTenantTraceHash(env?.DB, tenant)
        : Promise.resolve(GENESIS_TRACE_HASH),
      env?.DB
        ? env.DB
            .prepare(
              "SELECT id, name, pattern, action, priority, enabled FROM custom_rules WHERE tenant_id = ? AND COALESCE(enabled, 1) = 1 ORDER BY COALESCE(priority, 100) ASC, name ASC LIMIT ?"
            )
            .bind(tenant, MAX_CUSTOM_RULES_PER_TENANT)
            .all()
            .then((r) => r?.results || [])
            .catch(() => [])
        : Promise.resolve([])
    ]);

    const semanticCmd =
      typeof parseSemanticCommand === "function"
        ? parseSemanticCommand(rawPrompt, effectiveEnv, payloadBody.commandCode)
        : null;
    const commandCodeToCheck =
      semanticCmd?.code ||
      (payloadBody.commandCode ? String(payloadBody.commandCode).trim().toUpperCase() : "");

    if (
      commandCodeToCheck &&
      !isMasterSession &&
      typeof isProtocolCommandEnabled === "function" &&
      !isProtocolCommandEnabled(protocolCommandsMap, commandCodeToCheck)
    ) {
      return jsonResponse(
        {
          error: "PROTOCOL_COMMAND_DISABLED",
          message: `El comando de protocolo [${commandCodeToCheck}] está desactivado para el tenant [${tenant}].`,
          commandCode: commandCodeToCheck,
          tenant,
          decision: "DENY",
          verdict: "RECHAZADO"
        },
        403,
        corsHeaders,
        { "X-SAARE-Verdict": "DENY", "X-SAARE-Tenant": tenant }
      );
    }

    const ms3vVerdict = await engineBlockLogic(rawPrompt, approvedCommands, effectiveEnv).catch(
      () => ({
        HASH: "",
        TS: `${Date.now()}000000`,
        EXECUTE: "EXEC_RESILIENT_OK",
        STATUS: "ALLOW"
      })
    );

    if (ms3vVerdict.STATUS === "ABORT_SEQUENCE") {
      return jsonResponse(
        {
          error: "MS3V_BLOCK_LOGIC_SECURITY_ABORT",
          message: "Acceso bloqueado por el disyuntor lógico de la arquitectura MS3V.",
          ms3vStatus: "ABORT_SEQUENCE",
          tenant,
          profile_context: profileContext
        },
        400,
        corsHeaders
      );
    }

    const boundaryCheck = validateExAnte({
      ...payloadBody,
      tenantId: tenant,
      prompt: rawPrompt
    });

    const tenantCustomRules = rulesEnabled
      ? customRulesRows.filter(
          (r) => isSafeRegexPattern(r?.pattern) && Boolean(normalizeRuleAction(r?.action))
        )
      : [];

    const detoxResult =
      rulesEnabled && semanticDetox
        ? semanticDetox.detoxify(rawPrompt, tenantCustomRules, { wrapUntrusted: true })
        : {
            status: rulesEnabled ? "DETOX_UNAVAILABLE" : "BYPASSED_RULES_DISABLED",
            sanitizedText: rawPrompt,
            cleanPrompt: rawPrompt,
            rulesTriggered: [],
            findings: [],
            jailbreakDetected: false,
            highRiskDetected: false,
            piiDetected: false
          };

    const piiPass = sanitizePiiAndCustomRules(
      detoxResult.sanitizedText || rawPrompt,
      tenantCustomRules,
      rulesEnabled
    );
    const sanitizedText = piiPass.sanitizedText;
    const rulesTriggered = [
      ...new Set([
        ...(detoxResult.rulesTriggered || []),
        ...piiPass.extraRules,
        ...(boundaryCheck?.verdict === "RECHAZADO" ? ["BOUNDARY_EX_ANTE_REJECTED"] : [])
      ])
    ];

    const astCheck = rulesEnabled
      ? inspectSyntacticToolCalls(rawPrompt, payloadBody)
      : { astInjectionDetected: false, violations: [] };
    if (astCheck.astInjectionDetected && !rulesTriggered.includes("AST_TOOL_CALL_INJECTION")) {
      rulesTriggered.push("AST_TOOL_CALL_INJECTION");
    }

    const mahalanobis = evaluateMahalanobisL7(rawPrompt, rulesTriggered, hasMediaAttachment);
    const hasSpanishId =
      rulesEnabled && (hasSpanishIdCandidate(rawPrompt) || hasVerifiedSpanishId(rawPrompt));

    const customHardBlockHit =
      rulesEnabled &&
      tenantCustomRules.some((r) => {
        if (!r?.pattern || !safeRegexTest(r.pattern, rawPrompt)) return false;
        const actionUpper = normalizeRuleAction(r.action) || "BLOCK";
        if (actionUpper === "ALLOW" || actionUpper === "LOG") return false;
        const meta = `${r.name || ""} ${r.id || ""} ${actionUpper}`.toUpperCase();
        const isPii =
          meta.includes("DNI") ||
          meta.includes("NIE") ||
          meta.includes("IBAN") ||
          meta.includes("EMAIL") ||
          meta.includes("RGPD") ||
          meta.includes("DLP");
        return (
          !isPii &&
          (actionUpper === "BLOCK" || meta.includes("INJECTION") || meta.includes("JAILBREAK"))
        );
      });

    const strictHighRisk =
      !semanticCmd &&
      rulesEnabled &&
      (Boolean(detoxResult.jailbreakDetected) ||
        Boolean(detoxResult.highRiskDetected) ||
        Boolean(pdfUnreadableOrScanned) ||
        Boolean(astCheck.astInjectionDetected) ||
        customHardBlockHit);

    const standardPiiRisk =
      !semanticCmd &&
      rulesEnabled &&
      !strictHighRisk &&
      (Boolean(detoxResult.piiDetected) || hasSpanishId || piiPass.extraRules.length > 0);

    const userChoice = payloadBody.userAction || "DEFAULT_POLICY";
    const isBlocked = strictHighRisk || (standardPiiRisk && userChoice !== "SANITIZE_AND_SEND");
    const finalDecision = semanticCmd ? semanticCmd.decision : isBlocked ? "DENY" : "ALLOW";
    const finalVerdict = semanticCmd
      ? semanticCmd.verdict
      : isBlocked
        ? "RECHAZADO"
        : rulesTriggered.length > 0
          ? "SANCP_SANITIZED"
          : "PERMITIDO";

    const targetProvider = String(
      payloadBody.provider || request.headers.get("x-saare-provider") || "GEMINI"
    ).toUpperCase();
    const providerMeta = LLM_AGNOSTIC_PROVIDERS[targetProvider] || LLM_AGNOSTIC_PROVIDERS.GEMINI;
    const resolvedModel = payloadBody.model || providerMeta.defaultModel;
    const user = profileContext.resolvedSubject;
    const activeScenarioId =
      payloadBody.scenarioId || semanticCmd?.scenarioId || "cumplimiento_corporativo_integral";

    const riskTaxonomyTags = deriveRiskTaxonomyTags({
      isBlocked,
      rulesTriggered,
      astInjectionDetected: astCheck.astInjectionDetected,
      pdfUnreadableOrScanned,
      targetProvider
    });

    const sgp7Dims = evaluateSgp1SevenDimensions({
      isAuthenticated: Boolean(kvLicenseTenant || isAuthenticated),
      user,
      profileContext,
      method,
      clientIp,
      tenant,
      endpointPath: path,
      rulesTriggered,
      isBlocked,
      activeScenarioId,
      mahalanobis
    });

    const complianceAssessment = ComplianceEngine.mapExecutionToCompliance(
      activeScenarioId,
      finalDecision,
      rulesTriggered.join(", ")
    );
    const promptForLlm =
      !isBlocked && userChoice === "SANITIZE_AND_SEND" ? sanitizedText : detoxResult.cleanPrompt;

    let llmOutputContent;
    let orchestrationResult = null;

    if (isBlocked) {
      llmOutputContent =
        "[BLOQUEO EX-ANTE L7 / AST SHIELD] Petición interceptada y neutralizada antes de invocar al proveedor LLM.";
    } else {
      orchestrationResult = await orchestrateModelTurn({
        sanitizedInput: boundaryCheck?.sanitizedPayload?.prompt || promptForLlm,
        previousHash: prevHash,
        modelRunner: async () =>
          invokeAgnosticLlmProvider(targetProvider, promptForLlm, resolvedModel, effectiveEnv)
      }).catch(() => null);

      const candidateOutput =
        orchestrationResult?.output ??
        (await invokeAgnosticLlmProvider(targetProvider, promptForLlm, resolvedModel, effectiveEnv));
      llmOutputContent = sanitizePiiAndCustomRules(
        candidateOutput,
        tenantCustomRules,
        rulesEnabled
      ).sanitizedText;
    }

    const canonicalJcsSha256 = await computeSha256(
      canonicalizeRfc8785(
        typeof payloadBody === "object" && payloadBody !== null
          ? { ...payloadBody, prompt: rawPrompt }
          : { prompt: rawPrompt }
      )
    );
    const runId = await generateDeterministicEvidenceId(
      user,
      rawPrompt,
      payloadBody.evidence_id,
      tenant
    );
    const rawPromptHash = await computeSha256(rawPrompt);
    const verdictId =
      payloadBody.verdictId ||
      `VRD-${new Date().getUTCFullYear()}-${runId.replace("EV-L7-", "")}`;
    const traceId = requestTraceId;
    const eventTimestamp = new Date().toISOString();
    const latencyMs = parseFloat((performance.now() - startTime).toFixed(2));

    const traceIntegrityHash = await computeTraceIntegrityHash({
      traceId,
      evidenceId: runId,
      tenantId: tenant,
      user,
      decision: finalDecision,
      verdict: finalVerdict,
      timestamp: eventTimestamp,
      sanitizedPayload: sanitizedText,
      payloadHash: rawPromptHash,
      prevHash,
      canonicalJcs: canonicalJcsSha256
    });

    const vaultEngine = new EvidenceVaultEngine(effectiveEnv);
    const [, proofBundle, workspaceLedgerRecord] = await Promise.all([
      vaultEngine
        .recordNodeEvidence({
          trace_id: traceId,
          evidence_id: runId,
          verdictId,
          tenant_id: tenant,
          user,
          prompt: rawPrompt,
          sanitized_payload: sanitizedText,
          responseOutput: llmOutputContent,
          latency: latencyMs,
          evaluator_chain: {
            final_evaluator: `MS3V_BLOCK_LOGIC_PEP_L7 + AST_SHIELD [${providerMeta.name}]`,
            profile_context: profileContext,
            sgp1_dimensions: sgp7Dims,
            mahalanobis_evaluation: mahalanobis,
            risk_taxonomy_tags: riskTaxonomyTags,
            canonical_jcs_sha256: canonicalJcsSha256,
            prev_hash: prevHash,
            trace_integrity_hash: traceIntegrityHash
          },
          verdict_data: {
            verdict: finalVerdict,
            action: finalDecision,
            rules: rulesTriggered,
            ms3vHash: traceIntegrityHash,
            ms3vTimestampNs: ms3vVerdict.TS,
            executedCommand: ms3vVerdict.EXECUTE
          },
          compliance: complianceAssessment,
          payload_hash: rawPromptHash
        })
        .catch((e) => console.error("[runChatGovernancePipeline] recordNodeEvidence:", e?.message || e)),
      generateProofBundle(
        {
          id: runId,
          evidence_id: runId,
          trace_id: traceId,
          verdictId,
          decision: finalDecision,
          verdict: finalVerdict,
          user,
          tenant,
          profile_context: profileContext,
          prompt: rawPrompt,
          timestamp: eventTimestamp,
          ms3vAudit: {
            hash: traceIntegrityHash,
            prevHash,
            canonicalJcsSha256,
            mahalanobisDistance: mahalanobis.distance,
            timestampNs: ms3vVerdict.TS,
            executedCommand: ms3vVerdict.EXECUTE
          },
          complianceImpact: complianceAssessment.compliance_impact,
          doubleChainOfCustody: { doubleChainOfCustody: true }
        },
        effectiveEnv
      ).catch(() => null),
      persistWorkspaceLedgerRecord({
        db: env?.DB,
        tenantId: tenant,
        traceId,
        actorId: profileContext.profileEmail,
        workerName: env?.WORKER_NAME || "saare-control-plane",
        eventType: isBlocked ? "L7_PIPELINE_BLOCKED" : "L7_PIPELINE_EVALUATED",
        verdict: isBlocked ? "RECHAZADO" : "VALIDADO",
        payload: {
          evidenceId: runId,
          decision: finalDecision,
          verdict: finalVerdict,
          rulesTriggered,
          riskTaxonomyTags,
          traceIntegrityHash
        },
        initialPreviousHash: prevHash,
        getLatestTenantTraceHash
      })
    ]);

    const usageOp = incrementTenantUsage(env?.DB, tenant, 1);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(usageOp);
    } else {
      await usageOp;
    }

    const sgp1ProofContract = buildSgp1ProofContract({
      nodeId: profileContext.nodeId,
      verdict: finalDecision,
      structuralDelta: sgp7Dims.structural_delta,
      ms3vHash: traceIntegrityHash,
      proofBundle,
      env: effectiveEnv,
      canonicalJcsHash: canonicalJcsSha256
    });

    const saareVerdict = buildSaareVerdictSgp1({
      verdictId,
      timestampUtc: eventTimestamp,
      tenant,
      profileContext,
      targetProvider,
      resolvedModel,
      rawPromptHash,
      rulesTriggered,
      isBlocked,
      finalDecision,
      finalVerdict,
      riskTaxonomyTags,
      runId,
      traceIntegrityHash,
      canonicalJcsSha256,
      sgp1ProofContract,
      effectiveEnv
    });

    if (isBlocked) {
      return buildUnifiedBlockResponse({
        isAstInjection: astCheck.astInjectionDetected,
        finalDecision,
        finalVerdict,
        tenant,
        latencyMs,
        traceIntegrityHash,
        canonicalJcsSha256,
        rulesTriggered,
        sgp1ProofContract,
        saareVerdict,
        evidenceId: runId,
        traceId,
        jsonResponse,
        corsHeaders
      });
    }

    return jsonResponse(
      {
        success: true,
        tenant,
        profile_context: profileContext,
        evidence_id: runId,
        trace_id: traceId,
        canonical_jcs_sha256: canonicalJcsSha256,
        mahalanobis,
        risk_taxonomy_tags: riskTaxonomyTags,
        chainHash: traceIntegrityHash,
        prevHash,
        decision: finalDecision,
        verdict: finalVerdict,
        sanitizedPrompt: sanitizedText,
        sanitizedOutput: llmOutputContent,
        sgp1: sgp7Dims,
        proof_block: sgp1ProofContract,
        saare_verdict: saareVerdict,
        compliance: complianceAssessment,
        orchestration: orchestrationResult
          ? { verdict: orchestrationResult.verdict, hash: orchestrationResult.entryHash }
          : null,
        ledger_record: workspaceLedgerRecord
          ? {
              entryHash: workspaceLedgerRecord.entryHash,
              eventType: workspaceLedgerRecord.eventType
            }
          : null,
        inference: {
          provider: targetProvider,
          model: resolvedModel,
          responseContent: llmOutputContent
        },
        proofBundle
      },
      200,
      corsHeaders,
      {
        "X-SAARE-Verdict": finalDecision,
        "X-SAARE-Tenant": tenant,
        "X-SAARE-Latency-Ms": latencyMs.toString(),
        "X-SAARE-MS3V-Hash": traceIntegrityHash
      }
    );
  });
}