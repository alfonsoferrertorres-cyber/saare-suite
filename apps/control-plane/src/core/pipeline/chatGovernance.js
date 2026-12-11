// control-plane/src/core/pipeline/chatGovernance.js â€” Pipeline de Gobernanza L7 Ex-Ante S.A.A.R.E.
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
      message: "Se requiere un identificador de tenant vÃ¡lido.",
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

async function runSemanticDetoxSafe(rawPrompt, rulesEnabled, activeTenant, env) {
  if (!rulesEnabled || !semanticDetox) {
    return {
      sanitizedText: rawPrompt,
      rulesTriggered: [],
      jailbreakDetected: false,
      highRiskDetected: false
    };
  }

  try {
    if (typeof semanticDetox.detoxify === "function") {
      const res = await semanticDetox.detoxify(rawPrompt, [], {
        expedienteId: env?.EXPEDIENTE_ID,
        tenantId: activeTenant
      });
      return {
        sanitizedText: typeof res?.sanitizedText === "string" ? res.sanitizedText : rawPrompt,
        rulesTriggered: Array.isArray(res?.rulesTriggered) ? res.rulesTriggered : [],
        jailbreakDetected: Boolean(res?.jailbreakDetected),
        highRiskDetected: Boolean(res?.highRiskDetected)
      };
    }

    if (typeof semanticDetox.analyze === "function") {
      const res = await semanticDetox.analyze(rawPrompt, {
        rulesEnabled,
        tenantId: activeTenant,
        env
      });
      return {
        sanitizedText: typeof res?.sanitizedText === "string" ? res.sanitizedText : rawPrompt,
        rulesTriggered: Array.isArray(res?.rulesTriggered) ? res.rulesTriggered : [],
        jailbreakDetected: Boolean(res?.jailbreakDetected),
        highRiskDetected: Boolean(res?.highRiskDetected)
      };
    }
  } catch (detoxErr) {
    console.error("[runChatGovernancePipeline] Error en motor de desintoxicaciÃ³n:", detoxErr?.message || detoxErr);
    return {
      sanitizedText: rawPrompt,
      rulesTriggered: ["DETOX_ENGINE_ERROR_FAIL_CLOSED"],
      jailbreakDetected: false,
      highRiskDetected: true
    };
  }

  return {
    sanitizedText: rawPrompt,
    rulesTriggered: [],
    jailbreakDetected: false,
    highRiskDetected: false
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
          message: "Cuerpo de peticiÃ³n JSON invÃ¡lido o demasiado grande."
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
            message: "La cuota o el estado de suscripciÃ³n no permite procesar la peticiÃ³n.",
            tenant: activeTenant
          },
          402,
          corsHeaders
        );
      }
    }

    const rawPrompt = extractPromptText(body);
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

    const detoxResult = await runSemanticDetoxSafe(rawPrompt, rulesEnabled, activeTenant, env);
    const sanitizedText = detoxResult.sanitizedText;
    const rulesTriggered = detoxResult.rulesTriggered;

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
      sanitizedText,
      rulesTriggered,
      blocked: isBlocked
    });

    const [payloadSha256, prevHash] = await Promise.all([
      computeSha256(canonicalPayload),
      typeof getLatestTenantTraceHash === "function"
        ? getLatestTenantTraceHash(env?.DB, activeTenant).catch(() => GENESIS_TRACE_HASH)
        : Promise.resolve(GENESIS_TRACE_HASH)
    ]);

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
          action: isBlocked ? "DENY" : "ALLOW"
        }
      },
      env
    );

    const proofBundle = signedEnvelope.proofBundle;
    const resolvedTraceId = signedEnvelope.trace_id || traceId;
    const verdictId = signedEnvelope.verdictId;
    const resolvedIntegrityHash = integrityHash || proofBundle.payloadHash;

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
          prompt: rawPrompt,
          sanitized_payload: sanitizedText,
          responseOutput: isBlocked
            ? `[BLOQUEADO S.A.A.R.E. L7] Reglas: ${rulesTriggered.join(", ") || "POLICY_BLOCK"}`
            : `[S.A.A.R.E. L7 VERIFICADO] Prompt procesado bajo gobernanza ex-ante.`,
          decision: isBlocked ? "DENY" : "ALLOW",
          verdict: isBlocked ? "RECHAZADO" : "PERMITIDO",
          payload_hash: payloadSha256,
          ms3v_hash: resolvedIntegrityHash,
          merkleRoot: resolvedIntegrityHash,
          timestamp: eventTimestamp,
          compliance: {
            rulesTriggered,
            mahalanobis
          },
          evaluator_chain: {
            final_evaluator: "RUN_CHAT_GOVERNANCE_PIPELINE_L7",
            rulesTriggered,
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

    if (isBlocked) {
      return respond(
        {
          success: false,
          error: "GOVERNANCE_POLICY_BLOCK",
          blocked: true,
          tenant: activeTenant,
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
        { "X-SAARE-Tenant": activeTenant, "X-SAARE-Verdict": "DENY" }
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
        governance: {
          verdict: "ALLOW",
          rulesTriggered,
          sanitized: sanitizedText !== rawPrompt,
          mahalanobis,
          evidenceId,
          traceId: resolvedTraceId,
          verdictId,
          prevHash,
          integrityHash: resolvedIntegrityHash
        },
        proofBundle,
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: `[S.A.A.R.E. L7 VERIFICADO] Prompt procesado bajo gobernanza ex-ante (${rulesTriggered.length} reglas activadas).`
            },
            finish_reason: "stop"
          }
        ]
      },
      200,
      corsHeaders,
      { "X-SAARE-Tenant": activeTenant, "X-SAARE-Verdict": "ALLOW" }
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