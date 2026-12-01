import { requireTenantContext } from "@saare/tenant-context";
import { validateExPost } from "@saare/boundary-validator";
import { buildAuditRecord } from "@saare/audit-ledger";

const PROMPT_REGISTRY = {
  "EX_ANTE_INSPECTION_ONLY@1.0.0": {
    version: "1.0.0",
    systemInstruction:
      "Responde de forma técnica, concisa y verificable respetando estrictamente el tenantId y traceId activos."
  },
  "GOVERNED_CHAT@1.0.0": {
    version: "1.0.0",
    systemInstruction:
      "Actúa como asistente técnico gobernado. No asumas datos no proporcionados y mantén coherencia de inquilino."
  },
  "STRUCTURED_AUDIT@1.0.0": {
    version: "1.0.0",
    systemInstruction:
      "Devuelve análisis estructurado con conclusiones, riesgos y evidencias vinculadas al contexto de ejecución."
  }
};

export function resolveVersionedPrompt(mode = "EX_ANTE_INSPECTION_ONLY", version = "1.0.0") {
  const normalizedMode = String(mode || "EX_ANTE_INSPECTION_ONLY").trim().toUpperCase();
  const key = `${normalizedMode}@${version}`;
  return (
    PROMPT_REGISTRY[key] || {
      version,
      systemInstruction: PROMPT_REGISTRY["EX_ANTE_INSPECTION_ONLY@1.0.0"].systemInstruction
    }
  );
}

export function buildFallbackResponse(reason = "FALLBACK_TRIGGERED") {
  const ctx = requireTenantContext();
  return {
    success: false,
    verdict: "RECHAZADO",
    fallback: true,
    reason,
    tenantId: ctx.tenantId,
    traceId: ctx.traceId,
    content: `Solicitud detenida en orquestación segura (${reason}) para el inquilino ${ctx.tenantId}.`
  };
}

export async function orchestrateModelTurn({
  sanitizedInput,
  modelRunner,
  previousHash = null,
  promptVersion = "1.0.0"
}) {
  const ctx = requireTenantContext();
  const promptSpec = resolveVersionedPrompt(sanitizedInput?.mode, promptVersion);

  let rawOutput;
  try {
    rawOutput = await modelRunner({
      prompt: sanitizedInput.prompt,
      mode: sanitizedInput.mode,
      systemInstruction: promptSpec.systemInstruction,
      tenantId: ctx.tenantId,
      traceId: ctx.traceId
    });
  } catch (err) {
    const fallback = buildFallbackResponse(`MODEL_RUNNER_ERROR: ${err?.message || "unknown"}`);
    const auditRecord = await buildAuditRecord({
      eventType: "AI_ORCHESTRATION_FALLBACK",
      verdict: "RECHAZADO",
      payload: { reason: fallback.reason, promptVersion: promptSpec.version },
      previousHash
    });
    return { output: fallback, auditRecord };
  }

  const structuredCandidate = {
    content: typeof rawOutput === "string" ? rawOutput : rawOutput?.content ?? "",
    metadata: typeof rawOutput === "object" && rawOutput !== null ? rawOutput.metadata || {} : {},
    tenantId: ctx.tenantId,
    traceId: ctx.traceId
  };

  const postCheck = validateExPost(structuredCandidate);
  if (postCheck.verdict !== "VALIDADO") {
    const fallback = buildFallbackResponse(`EX_POST_REJECTED: ${postCheck.reasons.join("; ")}`);
    const auditRecord = await buildAuditRecord({
      eventType: "AI_OUTPUT_REJECTED",
      verdict: "RECHAZADO",
      payload: { reasons: postCheck.reasons, promptVersion: promptSpec.version },
      previousHash
    });
    return { output: fallback, auditRecord };
  }

  const validResponse = {
    success: true,
    verdict: "VALIDADO",
    fallback: false,
    promptVersion: promptSpec.version,
    tenantId: ctx.tenantId,
    traceId: ctx.traceId,
    content: postCheck.sanitizedOutput.content,
    metadata: structuredCandidate.metadata
  };

  const auditRecord = await buildAuditRecord({
    eventType: "AI_OUTPUT_VALIDATED",
    verdict: "VALIDADO",
    payload: {
      promptVersion: promptSpec.version,
      content: validResponse.content,
      metadata: validResponse.metadata
    },
    previousHash
  });

  return { output: validResponse, auditRecord };
}