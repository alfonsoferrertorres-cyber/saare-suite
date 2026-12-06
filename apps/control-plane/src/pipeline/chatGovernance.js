// control-plane/src/pipeline/chatGovernance.js ? Pipeline de Gobernanza L7 Ex-Ante S.A.A.R.E.
import {
  canonicalizeRfc8785,
  evaluateMahalanobisL7,
  semanticDetox
} from "../middleware/semanticDetoxEngine.js";
import { generateProofBundle } from "../services/proofBundle.js";
import { computeSha256 } from "../services/keyManager.js";

function defaultRespond(payload, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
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

export async function runChatGovernancePipeline(ctxObj = {}) {
  const {
    request,
    env = {},
    corsHeaders = {},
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
    parseSemanticCommand,
    isProtocolCommandEnabled,
    checkTenantQuotaAndStatus,
    incrementTenantUsage,
    generateDeterministicEvidenceId,
    computeTraceIntegrityHash
  } = ctxObj;

  const respond = typeof jsonResponse === "function" ? jsonResponse : defaultRespond;

  try {
    const body = request && typeof request.json === "function"
      ? await request.json().catch(() => ({}))
      : {};

    const headerTenant = request?.headers?.get?.("x-saare-tenant") || "";
    const bodyTenant = body.tenant_id || body.tenantId || body.tenant || "";
    const normHeaderTenant = String(headerTenant || "").trim().toUpperCase();
    const normBodyTenant = String(bodyTenant || "").trim().toUpperCase();

    if (normHeaderTenant && normBodyTenant && normHeaderTenant !== normBodyTenant) {
      if (typeof tenantConflictResponse === "function") {
        return tenantConflictResponse(corsHeaders, normHeaderTenant, normBodyTenant);
      }
      return respond({
        error: "TENANT_MISMATCH",
        message: "Conflicto entre cabecera x-saare-tenant y tenant del cuerpo."
      }, 403, corsHeaders);
    }
    const activeTenant = String(
      scopedTenantId || tenantId || bodyTenant || headerTenant || ""
    ).trim().toUpperCase();

    if (!activeTenant) {
      if (typeof tenantRequiredResponse === "function") {
        return tenantRequiredResponse(corsHeaders);
      }
      return respond({ error: "TENANT_REQUIRED", message: "Tenant requerido." }, 400, corsHeaders);
    }

    if (
      boundTenant &&
      bodyTenant &&
      String(bodyTenant).trim().toUpperCase() !== String(boundTenant).trim().toUpperCase() &&
      !isGlobalAdmin
    ) {
      if (typeof tenantConflictResponse === "function") {
        return tenantConflictResponse(corsHeaders, String(bodyTenant).toUpperCase(), String(boundTenant).toUpperCase());
      }
      return respond({ error: "TENANT_MISMATCH" }, 403, corsHeaders);
    }

    if (typeof checkTenantQuotaAndStatus === "function") {
      const quotaCheck = await checkTenantQuotaAndStatus(env?.DB, activeTenant, tenantPlan, isMasterSession);
      if (quotaCheck && quotaCheck.allowed === false) {
        return respond({
          error: quotaCheck.reason || "QUOTA_EXCEEDED",
          message: "Cuota o estado de suscripci?n no permite procesar la petici?n.",
          tenant: activeTenant
        }, 402, corsHeaders);
      }
    }

    const rawPrompt = extractPromptText(body);
    const rulesEnabled = typeof getTenantRulesEnabled === "function"
      ? await getTenantRulesEnabled(env, activeTenant)
      : true;

    const protocolCommands = typeof getTenantProtocolCommands === "function"
      ? await getTenantProtocolCommands(env, activeTenant)
      : {};

    const parsedCmd = typeof parseSemanticCommand === "function"
      ? parseSemanticCommand(rawPrompt, env, body.command || body.protocolCommand || "")
      : null;

    if (parsedCmd?.code && typeof isProtocolCommandEnabled === "function") {
      const cmdAllowed = isProtocolCommandEnabled(protocolCommands, parsedCmd.code);
      if (!cmdAllowed) {
        return respond({
          success: false,
          error: "PROTOCOL_COMMAND_DISABLED",
          blocked: true,
          tenant: activeTenant,
          command: parsedCmd.code
        }, 403, corsHeaders);
      }
    }

    const detoxEngine = semanticDetox && typeof semanticDetox.analyze === "function"
      ? semanticDetox
      : null;

    const detoxResult = detoxEngine
      ? await detoxEngine.analyze(rawPrompt, { rulesEnabled, tenantId: activeTenant, env })
      : {
          sanitizedText: rawPrompt,
          rulesTriggered: [],
          jailbreakDetected: false,
          highRiskDetected: false
        };

    const sanitizedText = typeof detoxResult.sanitizedText === "string"
      ? detoxResult.sanitizedText
      : rawPrompt;

    const rulesTriggered = Array.isArray(detoxResult.rulesTriggered)
      ? detoxResult.rulesTriggered
      : [];

    const hasMediaAttachment = Boolean(
      body.hasMediaAttachment ||
      (Array.isArray(body.messages) &&
        body.messages.some((m) => Array.isArray(m?.content) && m.content.some((c) => c?.type === "image_url" || c?.type === "audio")))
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

    const evidenceId = typeof generateDeterministicEvidenceId === "function"
      ? await generateDeterministicEvidenceId(
          body.user || "operator",
          rawPrompt,
          body.evidenceId,
          activeTenant
        ).catch(() => `EV-L7-${Date.now()}`)
      : `EV-L7-${Date.now()}`;

    const canonicalPayload = canonicalizeRfc8785({
      tenant: activeTenant,
      evidenceId,
      sanitizedText,
      rulesTriggered,
      blocked: isBlocked
    });

    const integrityHash = typeof computeTraceIntegrityHash === "function"
      ? await computeTraceIntegrityHash({
          traceId: `tr_${evidenceId}`,
          evidenceId,
          tenantId: activeTenant,
          user: body.user || "operator",
          decision: isBlocked ? "DENY" : "ALLOW",
          verdict: isBlocked ? "RECHAZADO" : "PERMITIDO",
          timestamp: new Date().toISOString(),
          sanitizedPayload: sanitizedText,
          payloadHash: await computeSha256(canonicalPayload),
          canonicalJcs: canonicalPayload
        }).catch(() => computeSha256(canonicalPayload))
      : await computeSha256(canonicalPayload);

    const signedEnvelope = await generateProofBundle({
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
    }, env);

    const proofBundle = signedEnvelope.proofBundle;
    const traceId = signedEnvelope.trace_id;
    const verdictId = signedEnvelope.verdictId;
    const resolvedIntegrityHash = integrityHash || proofBundle.payloadHash;

    if (typeof incrementTenantUsage === "function") {
      await incrementTenantUsage(env?.DB, activeTenant, 1).catch(() => {});
    }

    if (isBlocked) {
      return respond({
        success: false,
        error: "GOVERNANCE_POLICY_BLOCK",
        blocked: true,
        tenant: activeTenant,
        trace_id: traceId,
        evidenceId,
        rulesTriggered,
        mahalanobis,
        integrityHash: resolvedIntegrityHash,
        proofBundle
      }, 403, corsHeaders);
    }

    const modelName = body.model || "saare-l7-governed";

    return respond({
      success: true,
      id: `chatcmpl-${evidenceId}`,
      trace_id: traceId,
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
        traceId,
        verdictId,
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
    }, 200, corsHeaders);
  } catch (err) {
    console.error("[runChatGovernancePipeline] Error:", err?.message || err);
    return respond({
      error: "CHAT_GOVERNANCE_ERROR",
      message: err?.message || "Error interno en el pipeline de gobernanza."
    }, 500, corsHeaders);
  }
}

export default runChatGovernancePipeline;
