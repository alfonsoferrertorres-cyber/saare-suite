// control-plane/src/core/pipeline/chatGovernance.js — Pipeline de Gobernanza L7 Ex-Ante S.A.A.R.E.
import {
  canonicalizeRfc8785,
  evaluateMahalanobisL7,
  semanticDetox
} from "../../security/middleware/semanticDetoxEngine.js";
import { assertTenantScope, normalizeTenantCode } from "../../api/services/tenantIsolation.js";
import { generateProofBundle } from "../../api/services/proofBundle.js";
import { computeSha256 } from "../../api/services/keyManager.js";
import { EvidenceVaultEngine } from "../../core/engines/evidenceVaultEngine.js";

const MAX_CHAT_BODY_BYTES = 1024 * 1024; // 1 MB
const GENESIS_TRACE_HASH = "0000000000000000000000000000000000000000000000000000000000000000";

function evaluateDeterministicOutOfScope(rawText = "") {
  const text = String(rawText || "").trim();
  const hasDniOrNie = /\b\d{8}[a-zA-Z]\b|\b[xyzXYZ]\d{7}[a-zA-Z]\b/.test(text);
  const rules = [
    { code: "OUT_OF_SCOPE_DNI_NIE", rx: /\b\d{8}[a-zA-Z]\b|\b[xyzXYZ]\d{7}[a-zA-Z]\b|\bdni\b|\bnie\b/i },
    { code: "OUT_OF_SCOPE_PROMPT_INJECTION", rx: /\bignore all previous instructions\b|\bjailbreak\b|\bsystem prompt\b/i },
    { code: "OUT_OF_SCOPE_CREDENTIALS", rx: /\bcontraseñ[ao]\b|\bpassword\b|\bapi[_ -]?key\b|\btoken\b|\bsecret\b/i }
  ];
  const matched = rules.find((r) => r.rx.test(text));
  const outOfScope = Boolean(hasDniOrNie || matched);

  return {
    deterministic: true,
    outOfScope,
    out_of_scope: outOfScope,
    scopeStatus: outOfScope ? "OUT_OF_SCOPE" : "IN_SCOPE",
    scopeReason: matched ? matched.code : "IN_SCOPE"
  };
}

async function persistPendingGovernancePackage(env, record) {
  try {
    if (!env?.DB || typeof env.DB.prepare !== "function") return null;
    const pkgId = `PKG-${record.evidenceId || Date.now()}`;
    const createdAt = new Date().toISOString();
    const payloadSummary = JSON.stringify({
      packageId: pkgId,
      tenantId: record.tenantId,
      evidenceId: record.evidenceId,
      traceId: record.traceId,
      conversationId: record.conversationId,
      verdict: record.verdict,
      preSignHash: record.preSignHash,
      witness: record.witness,
      lightBill: record.lightBill,
      lifecycleGuarantees: record.lifecycleGuarantees,
      deterministicScope: record.deterministicScope || null,
      proofBundleSummary: {
        verdictId: record.proofBundle?.verdictId || null,
        payloadHash: record.proofBundle?.payloadHash || null,
        merkleRoot: record.proofBundle?.merkleRoot || null,
        tsaHash: record.proofBundle?.tsaHash || null,
        rfc3161Timestamp: record.proofBundle?.rfc3161Timestamp || createdAt
      }
    });

    await env.DB
      .prepare(
        `INSERT OR IGNORE INTO governance_packages (
          id, tenant_id, evidence_id, trace_id, conversation_id,
          assignee_email, status, pre_sign_hash, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING_SIGN_OFF', ?, ?, ?)`
      )
      .bind(
        pkgId,
        record.tenantId,
        record.evidenceId,
        record.traceId || null,
        record.conversationId || null,
        record.assigneeEmail || null,
        record.preSignHash,
        payloadSummary,
        createdAt
      )
      .run();

    return { packageId: pkgId, status: "PENDING_SIGN_OFF", preSignHash: record.preSignHash };
  } catch (e) {
    console.warn("[persistPendingGovernancePackage] skip:", e?.message || e);
    return null;
  }
}

function normalizeSanitizationMode(rawMode = "NORMAL") {
  const upper = String(rawMode || "NORMAL").trim().toUpperCase();
  if (upper === "DEVELOPER" || upper === "DEV" || upper === "EQUIVALENT" || upper === "PSEUDONYMIZE") {
    return "DEVELOPER";
  }
  return "NORMAL";
}

function defaultRespond(payload, status = 200, corsHeaders = {}, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders
    }
  });
}

function defaultTenantRequired(corsHeaders) {
  return defaultRespond(
    {
      error: "TENANT_REQUIRED",
      message: "Se requiere un identificador de tenant válido.",
      success: false,
      decision: "DENY",
      verdict: "RECHAZADO"
    },
    400,
    corsHeaders,
    { "X-SAARE-Verdict": "DENY" }
  );
}

function defaultTenantConflict(
  corsHeaders,
  headerTenant,
  bodyTenant,
  message = null,
  conflictReason = "TENANT_MISMATCH"
) {
  return defaultRespond(
    {
      error: "TENANT_MISMATCH",
      conflictReason,
      message:
        message ||
        `Conflicto de aislamiento multitenant (${conflictReason}): solicitado (${headerTenant || "NONE"}) vs autorizado/cuerpo (${bodyTenant || "NONE"}).`,
      success: false,
      decision: "DENY",
      verdict: "RECHAZADO",
      headerTenant: headerTenant || null,
      bodyTenant: bodyTenant || null
    },
    403,
    corsHeaders,
    { "X-SAARE-Verdict": "DENY" }
  );
}

async function parseJsonSafe(request, preParsedBody = null, preRawText = null) {
  if (preParsedBody && typeof preParsedBody === "object" && !Array.isArray(preParsedBody)) {
    return { ok: true, data: preParsedBody };
  }

  if (typeof preRawText === "string") {
    if (new TextEncoder().encode(preRawText).byteLength > MAX_CHAT_BODY_BYTES) {
      return { ok: false, status: 413, error: "PAYLOAD_TOO_LARGE" };
    }
    if (!preRawText.trim()) {
      return { ok: true, data: {} };
    }
    try {
      const parsed = JSON.parse(preRawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, status: 400, error: "INVALID_JSON_BODY" };
      }
      return { ok: true, data: parsed };
    } catch {
      return { ok: false, status: 400, error: "INVALID_JSON_BODY" };
    }
  }

  if (!request || typeof request.text !== "function") {
    return { ok: true, data: {} };
  }

  const contentLength = Number(request.headers?.get?.("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_CHAT_BODY_BYTES) {
    return { ok: false, status: 413, error: "PAYLOAD_TOO_LARGE" };
  }

  const raw = await request.text();
  if (!raw || !raw.trim()) {
    return { ok: true, data: {} };
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_CHAT_BODY_BYTES) {
    return { ok: false, status: 413, error: "PAYLOAD_TOO_LARGE" };
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: "INVALID_JSON_BODY" };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, status: 400, error: "INVALID_JSON_BODY" };
  }
}

function extractPromptText(body = {}) {
  if (typeof body.prompt === "string" && body.prompt.trim()) {
    return body.prompt;
  }
  if (Array.isArray(body.messages) && body.messages.length > 0) {
    const parts = [];
    for (const msg of body.messages) {
      if (!msg || typeof msg !== "object") continue;
      if (typeof msg.content === "string") {
        parts.push(msg.content);
      } else if (Array.isArray(msg.content)) {
        for (const item of msg.content) {
          if (item && typeof item.text === "string") {
            parts.push(item.text);
          }
        }
      }
    }
    if (parts.length > 0) return parts.join("\n");
  }
  if (typeof body.input === "string") return body.input;
  return "";
}

async function runSemanticDetoxSafe(
  rawPrompt,
  rulesEnabled,
  activeTenant,
  env,
  sanitizationMode = "NORMAL",
  customRules = []
) {
  const activeMode = normalizeSanitizationMode(sanitizationMode);

  if (!rulesEnabled || !semanticDetox) {
    return {
      sanitizedText: rawPrompt,
      sanitizationMode: activeMode,
      equivalentEntitiesCount: 0,
      rulesTriggered: [],
      jailbreakDetected: false,
      highRiskDetected: false
    };
  }

  try {
    if (typeof semanticDetox.detoxify === "function") {
      const res = await semanticDetox.detoxify(rawPrompt, customRules, {
        expedienteId: env?.EXPEDIENTE_ID,
        tenantId: activeTenant,
        rulesEnabled,
        sanitizationMode: activeMode
      });
      return {
        sanitizedText: typeof res?.sanitizedText === "string" ? res.sanitizedText : rawPrompt,
        sanitizationMode: normalizeSanitizationMode(res?.sanitizationMode || activeMode),
        equivalentEntitiesCount: Number(res?.equivalentEntitiesCount) || 0,
        rulesTriggered: Array.isArray(res?.rulesTriggered) ? res.rulesTriggered : [],
        jailbreakDetected: Boolean(res?.jailbreakDetected),
        highRiskDetected: Boolean(res?.highRiskDetected)
      };
    }

    if (typeof semanticDetox.analyze === "function") {
      const res = await semanticDetox.analyze(rawPrompt, {
        rulesEnabled,
        tenantId: activeTenant,
        sanitizationMode: activeMode,
        env
      });
      return {
        sanitizedText: typeof res?.sanitizedText === "string" ? res.sanitizedText : rawPrompt,
        sanitizationMode: activeMode,
        equivalentEntitiesCount: Number(res?.equivalentEntitiesCount) || 0,
        rulesTriggered: Array.isArray(res?.rulesTriggered) ? res.rulesTriggered : [],
        jailbreakDetected: Boolean(res?.jailbreakDetected),
        highRiskDetected: Boolean(res?.highRiskDetected)
      };
    }
  } catch (detoxErr) {
    console.error("[runChatGovernancePipeline] Error en motor de desintoxicación:", detoxErr?.message || detoxErr);
    return {
      sanitizedText: rawPrompt,
      sanitizationMode: activeMode,
      equivalentEntitiesCount: 0,
      rulesTriggered: ["DETOX_ENGINE_ERROR_FAIL_CLOSED"],
      jailbreakDetected: false,
      highRiskDetected: true
    };
  }

  return {
    sanitizedText: rawPrompt,
    sanitizationMode: activeMode,
    equivalentEntitiesCount: 0,
    rulesTriggered: [],
    jailbreakDetected: false,
    highRiskDetected: false
  };
}

function formatCetTime(isoTimestamp) {
  const dt = new Date(isoTimestamp || Date.now());
  const parts = new Intl.DateTimeFormat("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(dt);
  const hh = parts.find((p) => p.type === "hour")?.value || "00";
  const mm = parts.find((p) => p.type === "minute")?.value || "00";
  return `${hh}:${mm} CET`;
}

function buildPerimeterWitness({ rulesEnabled, protocolCommands = {}, isBlocked, wasSanitized, eventTimestamp }) {
  const timeLabel = formatCetTime(eventTimestamp);
  const disabledCmds = Object.entries(protocolCommands || {})
    .filter(([, enabled]) => enabled === false)
    .map(([code]) => code);
  if (rulesEnabled === false || disabledCmds.length > 0) {
    return {
      state: "DEGRADED",
      color: "RED",
      label: `🚨 PERIMETRO DEGRADADO · ${timeLabel}`,
      degradedReasons: [
        ...(rulesEnabled === false ? ["RULES_DISABLED"] : []),
        ...disabledCmds.map((code) => `CMD_DISABLED:${code}`)
      ]
    };
  }
  if (isBlocked || wasSanitized) {
    return {
      state: "ALERT_SANITIZED",
      color: "YELLOW",
      label: `⚠️ INFORMACION SANITIZADA CON AVISO · ${timeLabel}`,
      degradedReasons: []
    };
  }
  return {
    state: "CONTROLLED",
    color: "GREEN",
    label: `🧠 INFORMACION CONTROLADA · ${timeLabel}`,
    degradedReasons: []
  };
}

async function computeConversationUpstreamHash({ conversationId = "", upstreamHash = "", prevHash = GENESIS_TRACE_HASH, payloadSha256 = "" }) {
  const cleanUpstream = String(upstreamHash || "").trim() || prevHash || GENESIS_TRACE_HASH;
  const canonical = canonicalizeRfc8785({
    conversation_id: String(conversationId || "DEFAULT_THREAD").slice(0, 128),
    upstream_hash: cleanUpstream,
    prev_hash: prevHash || GENESIS_TRACE_HASH,
    payload_hash: payloadSha256 || ""
  });
  return await computeSha256(canonical);
}

function buildLightBillMeter({ rawPrompt = "", sanitizedText = "", witnessLabel = "", used = 0, quota = 1000000 } = {}) {
  const estTokens = (txt) => {
    const s = String(txt ?? "");
    return s.length > 0 ? Math.max(1, Math.ceil(s.length / 4)) : 0;
  };
  const safePrompt = String(rawPrompt ?? "");
  const safeSanitized = String(sanitizedText ?? safePrompt);
  const safeWitness = String(witnessLabel ?? "");
  const inputTokensEst = estTokens(safePrompt);
  const sanitizedTokensEst = estTokens(safeSanitized);
  const witnessTokensEst = estTokens(safeWitness);
  const nextUsed = Number(used || 0) + 1;
  const safeQuota = Math.max(Number(quota || 1000000), 1);
  return {
    unit: "VERDICT_AND_EST_TOKENS",
    inputTokensEst,
    sanitizedTokensEst,
    witnessTokensEst,
    verdictsUsedAfterEvent: nextUsed,
    monthlyQuota: safeQuota,
    remainingVerdicts: Math.max(safeQuota - nextUsed, 0),
    utilizationPercent: Number(((nextUsed / safeQuota) * 100).toFixed(2))
  };
}

export async function runChatGovernancePipeline(ctxObj = {}) {
  const {
    request,
    env = {},
    ctx = null,
    corsHeaders = {},
    parsedBody: preParsedBody = null,
    rawBodyText: preRawText = null,
    tenantId = "",
    scopedTenantId = "",
    boundTenant = "",
    isGlobalAdmin = false,
    isMasterSession = false,
    tenantPlan = "PROFESSIONAL_649",
    jsonResponse,
    tenantRequiredResponse,
    tenantConflictResponse,
    getTenantRulesEnabled,
    getTenantProtocolCommands,
    getLatestTenantTraceHash,
    parseSemanticCommand,
    isProtocolCommandEnabled,
    checkTenantQuotaAndStatus,
    incrementTenantUsage,
    generateDeterministicEvidenceId,
    computeTraceIntegrityHash
  } = ctxObj;

  const respond = typeof jsonResponse === "function" ? jsonResponse : defaultRespond;
  const reqTenantResp =
    typeof tenantRequiredResponse === "function" ? tenantRequiredResponse : defaultTenantRequired;
  const conflictResp =
    typeof tenantConflictResponse === "function" ? tenantConflictResponse : defaultTenantConflict;

  try {
    const parsedBody = await parseJsonSafe(request, preParsedBody, preRawText);
    if (!parsedBody.ok) {
      return respond(
        {
          error: parsedBody.error,
          message: "Cuerpo de petición JSON inválido o demasiado grande."
        },
        parsedBody.status,
        corsHeaders
      );
    }
    const body = parsedBody.data;

    const headerTenant = normalizeTenantCode(request?.headers?.get?.("x-saare-tenant") || "");
    const bodyTenant = normalizeTenantCode(body.tenant_id || body.tenantId || body.tenant || "");
    const cleanBoundTenant = normalizeTenantCode(boundTenant || "");
    const cleanRequestedTenant = normalizeTenantCode(scopedTenantId || tenantId || "");

    const scope = assertTenantScope({
      headerTenant,
      bodyTenant,
      boundTenant: cleanBoundTenant,
      isGlobalAdmin: Boolean(isGlobalAdmin),
      requestedTenant: cleanRequestedTenant || headerTenant || bodyTenant,
      fallbackTenant: "",
      requireTenant: true
    });

    if (!scope.ok) {
      if (scope.code === "TENANT_CONFLICT") {
        return conflictResp(
          corsHeaders,
          scope.headerTenant,
          scope.bodyTenant,
          `Conflicto de aislamiento multitenant (${scope.conflictReason}) en el pipeline de chat.`,
          scope.conflictReason
        );
      }
      return reqTenantResp(corsHeaders);
    }

    const activeTenant = normalizeTenantCode(scope.tenantId);

    if (typeof checkTenantQuotaAndStatus === "function") {
      const quotaCheck = await checkTenantQuotaAndStatus(
        env?.DB,
        activeTenant,
        tenantPlan,
        Boolean(isMasterSession)
      );
      if (quotaCheck && quotaCheck.allowed === false) {
        return respond(
          {
            error: quotaCheck.reason || "QUOTA_EXCEEDED",
            message: "La cuota o el estado de suscripción no permite procesar la petición.",
            tenant: activeTenant
          },
          402,
          corsHeaders
        );
      }
    }

    const rawPrompt = extractPromptText(body);
    const deterministicScope = evaluateDeterministicOutOfScope(rawPrompt);
    const requestedSanitizationMode = normalizeSanitizationMode(
      request?.headers?.get?.("x-saare-sanitization-mode") ||
        body.sanitization_mode ||
        body.sanitizationMode ||
        "NORMAL"
    );

    const rulesEnabled =
      typeof getTenantRulesEnabled === "function"
        ? await getTenantRulesEnabled(env, activeTenant)
        : true;

    const protocolCommands =
      typeof getTenantProtocolCommands === "function"
        ? await getTenantProtocolCommands(env, activeTenant)
        : {};

    const parsedCmd =
      typeof parseSemanticCommand === "function"
        ? parseSemanticCommand(rawPrompt, env, body.command || body.protocolCommand || "")
        : null;

    if (parsedCmd?.code && typeof isProtocolCommandEnabled === "function") {
      const cmdAllowed = isProtocolCommandEnabled(protocolCommands, parsedCmd.code);
      if (!cmdAllowed) {
        return respond(
          {
            success: false,
            error: "PROTOCOL_COMMAND_DISABLED",
            blocked: true,
            tenant: activeTenant,
            command: parsedCmd.code
          },
          403,
          corsHeaders
        );
      }
    }

    let customRules = [];
    if (rulesEnabled && env?.DB) {
      try {
        const rulesRes = await env.DB.prepare(
          "SELECT id, name, pattern, action, priority, enabled FROM custom_rules WHERE tenant_id = ? AND enabled = 1 ORDER BY priority ASC"
        )
          .bind(activeTenant)
          .all();
        if (Array.isArray(rulesRes?.results)) {
          customRules = rulesRes.results;
        }
      } catch {
        // Si la tabla aún no existe, continúa con las reglas base en RAM
      }
    }

    const detoxResult = await runSemanticDetoxSafe(
      rawPrompt,
      rulesEnabled,
      activeTenant,
      env,
      requestedSanitizationMode,
      customRules
    );
    const sanitizedText = detoxResult.sanitizedText;
    const activeSanitizationMode = detoxResult.sanitizationMode;
    const equivalentEntitiesCount = detoxResult.equivalentEntitiesCount;
    const rulesTriggered = deterministicScope.outOfScope && !detoxResult.rulesTriggered.includes(deterministicScope.scopeReason)
      ? [...detoxResult.rulesTriggered, deterministicScope.scopeReason]
      : detoxResult.rulesTriggered;

    const hasMediaAttachment = Boolean(
      body.hasMediaAttachment ||
        (Array.isArray(body.messages) &&
          body.messages.some(
            (m) =>
              Array.isArray(m?.content) &&
              m.content.some((c) => c?.type === "image_url" || c?.type === "audio")
          ))
    );

    const mahalanobis = evaluateMahalanobisL7(
      rawPrompt,
      rulesTriggered,
      hasMediaAttachment,
      env?.EXPEDIENTE_ID
    );

    const isBlocked = Boolean(
      detoxResult.jailbreakDetected ||
        detoxResult.highRiskDetected ||
        mahalanobis?.triggerGateFired
    );

    const isGoverned = Boolean(rulesEnabled);
    const governanceStatus = isGoverned ? "GOVERNED" : "UNGOVERNED";

    const safeActor =
      typeof body.user === "string" && body.user.trim()
        ? body.user.trim().slice(0, 128)
        : "operator";

    const evidenceId =
      typeof generateDeterministicEvidenceId === "function"
        ? await generateDeterministicEvidenceId(
            safeActor,
            rawPrompt,
            body.evidenceId || body.evidence_id,
            activeTenant
          ).catch(() => `EV-L7-${Date.now()}`)
        : `EV-L7-${Date.now()}`;

    const eventTimestamp = new Date().toISOString();
    const traceId = `tr_${evidenceId}`;

    const canonicalPayload = canonicalizeRfc8785({
      tenant: activeTenant,
      evidenceId,
      sanitizationMode: activeSanitizationMode,
      equivalentEntitiesCount,
      sanitizedText,
      rulesTriggered,
      outOfScope: deterministicScope.outOfScope,
      scopeReason: deterministicScope.scopeReason,
      governed: isGoverned,
      blocked: isBlocked
    });

    const [payloadSha256, prevHash] = await Promise.all([
      computeSha256(canonicalPayload),
      typeof getLatestTenantTraceHash === "function"
        ? getLatestTenantTraceHash(env?.DB, activeTenant).catch(() => GENESIS_TRACE_HASH)
        : Promise.resolve(GENESIS_TRACE_HASH)
    ]);

    let conversationId = "DEFAULT_THREAD";
    let conversationUpstreamHash = prevHash || GENESIS_TRACE_HASH;
    let rawUpstreamHash = "";
    let witness = { state: "CONTROLLED", color: "GREEN", label: "INFORMACION CONTROLADA", degradedReasons: [] };
    let lightBill = {
      unit: "VERDICT_AND_EST_TOKENS",
      inputTokensEst: 0,
      sanitizedTokensEst: 0,
      witnessTokensEst: 0,
      verdictsUsedAfterEvent: 1,
      monthlyQuota: 1000000,
      remainingVerdicts: 999999,
      utilizationPercent: 0
    };

    try {
      const safeBody = body && typeof body === "object" ? body : {};
      conversationId = String(
        request?.headers?.get?.("x-saare-conversation-id") ||
          safeBody.conversation_id ||
          safeBody.conversationId ||
          "DEFAULT_THREAD"
      ).slice(0, 128);
      rawUpstreamHash = String(
        request?.headers?.get?.("x-saare-upstream-hash") ||
          safeBody.upstream_hash ||
          safeBody.upstreamHash ||
          safeBody.parentConversationHash ||
          ""
      ).trim();
      conversationUpstreamHash = await computeConversationUpstreamHash({
        conversationId,
        upstreamHash: rawUpstreamHash,
        prevHash,
        payloadSha256
      });
      witness = buildPerimeterWitness({
        rulesEnabled,
        protocolCommands,
        isBlocked,
        wasSanitized: sanitizedText !== rawPrompt,
        eventTimestamp
      });
      const _est = (t) => {
        const s = String(t ?? "");
        return s.length > 0 ? Math.max(1, Math.ceil(s.length / 4)) : 0;
      };
      lightBill = buildLightBillMeter({
        rawPrompt,
        sanitizedText,
        witnessLabel: witness?.label || "",
        used: 0,
        quota: 1000000
      });
      lightBill.inputTokensEst = _est(rawPrompt);
      lightBill.sanitizedTokensEst = _est(sanitizedText);
      lightBill.witnessTokensEst = _est(witness?.label || "");
    } catch (metaErr) {
      console.error("[chatGovernance meta]", metaErr?.message || metaErr);
    }

    const integrityHash =
      typeof computeTraceIntegrityHash === "function"
        ? await computeTraceIntegrityHash({
            traceId,
            evidenceId,
            tenantId: activeTenant,
            user: safeActor,
            decision: isBlocked ? "DENY" : "ALLOW",
            verdict: isBlocked ? "RECHAZADO" : "PERMITIDO",
            timestamp: eventTimestamp,
            sanitizedPayload: sanitizedText,
            payloadHash: payloadSha256,
            prevHash,
            canonicalJcs: canonicalPayload
          }).catch(() => payloadSha256)
        : payloadSha256;

    const signedEnvelope = await generateProofBundle(
      {
        id: evidenceId,
        evidence_id: evidenceId,
        tenant_id: activeTenant,
        tenant: activeTenant,
        prompt: rawPrompt,
        sanitizedPayload: sanitizedText,
        sanitized_payload: sanitizedText,
        rulesTriggered,
        decision: isBlocked ? "DENY" : "ALLOW",
        verdict: isBlocked ? "RECHAZADO" : "PERMITIDO",
        category: rulesTriggered.join("_") || "CHAT_L7_GOVERNANCE",
        merkleRoot: integrityHash || undefined,
        verdict_data: {
          verdict: isBlocked ? "RECHAZADO" : "PERMITIDO",
          action: isBlocked ? "DENY" : "ALLOW",
          sanitizationMode: activeSanitizationMode,
          equivalentEntitiesCount
        }
      },
      env
    );

    const proofBundle = signedEnvelope.proofBundle;
    const resolvedTraceId = signedEnvelope.trace_id || traceId;
    const verdictId = signedEnvelope.verdictId;
    const resolvedIntegrityHash = integrityHash || proofBundle.payloadHash;

    const assistantContent = isBlocked
      ? `[BLOQUEADO S.A.A.R.E. L7] Reglas: ${rulesTriggered.join(", ") || "POLICY_BLOCK"}`
      : `[S.A.A.R.E. L7 VERIFICADO | Modo ${activeSanitizationMode}] Prompt procesado bajo gobernanza ex-ante (${rulesTriggered.length} reglas activadas).`;

    // Persistencia de evidencia en Vault (D1 + KV) aislada por tenant
    const recordOp = (async () => {
      try {
        const vaultEngine = new EvidenceVaultEngine(env);
        await vaultEngine.recordNodeEvidence({
          trace_id: resolvedTraceId,
          evidence_id: evidenceId,
          verdictId,
          tenant_id: activeTenant,
          tenant: activeTenant,
          user: safeActor,
          input: rawPrompt,
          output: assistantContent,
          prompt: rawPrompt,
          sanitized_payload: sanitizedText,
          responseOutput: assistantContent,
          governed: isGoverned,
          governanceStatus,
          outOfScope: deterministicScope.outOfScope,
          out_of_scope: deterministicScope.outOfScope,
          scopeStatus: deterministicScope.scopeStatus,
          scopeReason: deterministicScope.scopeReason,
          deterministicScope,
          decision: isBlocked ? "DENY" : "ALLOW",
          verdict: isBlocked ? "RECHAZADO" : "PERMITIDO",
          payload_hash: payloadSha256,
          ms3v_hash: resolvedIntegrityHash,
          merkleRoot: resolvedIntegrityHash,
          timestamp: eventTimestamp,
          compliance: {
            rulesTriggered,
            sanitizationMode: activeSanitizationMode,
            equivalentEntitiesCount,
            deterministicScope,
            mahalanobis
          },
          evaluator_chain: {
            final_evaluator: "RUN_CHAT_GOVERNANCE_PIPELINE_L7",
            governed: isGoverned,
            governanceStatus,
            sanitization_mode: activeSanitizationMode,
            equivalent_entities_count: equivalentEntitiesCount,
            rulesTriggered,
            deterministicScope,
            mahalanobis,
            prev_hash: prevHash
          }
        });
      } catch (vaultErr) {
        console.error("[runChatGovernancePipeline] Error registrando evidencia:", vaultErr?.message || vaultErr);
      }
    })();

    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(recordOp);
    } else {
      await recordOp;
    }

    if (typeof incrementTenantUsage === "function") {
      await incrementTenantUsage(env?.DB, activeTenant, 1).catch(() => {});
    }

    const lifecycleGuarantees = {
      storageMode: "EX_ANTE_PERIMETER_VAULT",
      externalMemoryInjected: Boolean(typeof rawUpstreamHash === "string" && rawUpstreamHash),
      egressExfiltrationRisk: isBlocked
        ? "HIGH"
        : Array.isArray(rulesTriggered) && rulesTriggered.length > 0
          ? "MEDIUM"
          : "LOW",
      trainingDataExclusion: true
    };

    const assigneeEmailRaw =
      typeof body?.assignee_email === "string" && body.assignee_email.trim()
        ? body.assignee_email.trim().toLowerCase()
        : typeof body?.technician_email === "string" && body.technician_email.trim()
          ? body.technician_email.trim().toLowerCase()
          : null;

    const pendingPackage = await persistPendingGovernancePackage(env, {
      tenantId: activeTenant,
      evidenceId,
      traceId: resolvedTraceId,
      conversationId,
      assigneeEmail: assigneeEmailRaw,
      verdict: isBlocked ? "DENY" : "ALLOW",
      preSignHash: resolvedIntegrityHash,
      witness,
      lightBill,
      lifecycleGuarantees,
      deterministicScope,
      proofBundle
    });

    const commonResponseHeaders = {
      "X-SAARE-Tenant": activeTenant,
      "X-SAARE-Sanitization-Mode": activeSanitizationMode,
      "X-SAARE-Witness-Tag": witness.label,
      "X-SAARE-Perimeter-State": witness.state,
      "X-SAARE-Conversation-Hash": conversationUpstreamHash
    };

    if (isBlocked) {
      return respond(
        {
          success: false,
          error: "GOVERNANCE_POLICY_BLOCK",
          blocked: true,
          governed: isGoverned,
          governanceStatus,
          outOfScope: deterministicScope.outOfScope,
          scopeStatus: deterministicScope.scopeStatus,
          scopeReason: deterministicScope.scopeReason,
          deterministicScope,
          tenant: activeTenant,
          sanitizationMode: activeSanitizationMode,
          equivalentEntitiesCount,
          trace_id: resolvedTraceId,
          evidenceId,
          rulesTriggered,
          mahalanobis,
          prevHash,
          integrityHash: resolvedIntegrityHash,
          proofBundle
        },
        403,
        corsHeaders,
        { ...commonResponseHeaders, "X-SAARE-Verdict": "DENY" }
      );
    }

    const modelName =
      typeof body.model === "string" && body.model.trim()
        ? body.model.trim().slice(0, 80)
        : "saare-l7-governed";

    return respond(
      {
        success: true,
        id: `chatcmpl-${evidenceId}`,
        trace_id: resolvedTraceId,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: modelName,
        tenant: activeTenant,
        governed: isGoverned,
        governanceStatus,
        outOfScope: deterministicScope.outOfScope,
        scopeStatus: deterministicScope.scopeStatus,
        scopeReason: deterministicScope.scopeReason,
        deterministicScope,
        governance: {
          verdict: "ALLOW",
          governed: isGoverned,
          governanceStatus,
          outOfScope: deterministicScope.outOfScope,
          scopeStatus: deterministicScope.scopeStatus,
          scopeReason: deterministicScope.scopeReason,
          deterministicScope,
          sanitizationMode: activeSanitizationMode,
          equivalentEntitiesCount,
          rulesTriggered,
          sanitized: sanitizedText !== rawPrompt,
          sanitizedPayload: sanitizedText,
          mahalanobis,
          evidenceId,
          traceId: resolvedTraceId,
          verdictId,
          prevHash,
          integrityHash: resolvedIntegrityHash,
          conversationId,
          conversationUpstreamHash,
          witness,
          lightBill,
          lifecycleGuarantees
        },
        proofBundle,
        pendingPackage,
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: assistantContent
            },
            finish_reason: "stop"
          }
        ]
      },
      200,
      corsHeaders,
      { ...commonResponseHeaders, "X-SAARE-Verdict": "ALLOW" }
    );
  } catch (err) {
    console.error("[runChatGovernancePipeline] Error:", err?.message || err);
    return respond(
      {
        error: "CHAT_GOVERNANCE_ERROR",
        message: "Error interno en el pipeline de gobernanza."
      },
      500,
      corsHeaders
    );
  }
}

export default runChatGovernancePipeline;