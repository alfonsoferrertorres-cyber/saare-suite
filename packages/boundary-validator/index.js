import { requireTenantContext } from "@saare/tenant-context";

const MAX_PROMPT_LENGTH = 16000;
const ALLOWED_MODES = new Set([
  "EX_ANTE_INSPECTION_ONLY",
  "GOVERNED_CHAT",
  "STRUCTURED_AUDIT"
]);

export function sanitizeText(input) {
  if (typeof input !== "string") return "";
  return input
    .replace(/\u0000/g, "")
    .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim();
}

export function validateExAnte(payload = {}) {
  const ctx = requireTenantContext();
  const prompt = sanitizeText(payload?.prompt ?? "");
  const mode = typeof payload?.mode === "string" && payload.mode.trim()
    ? payload.mode.trim().toUpperCase()
    : "EX_ANTE_INSPECTION_ONLY";

  const reasons = [];

  if (!prompt) {
    reasons.push("EMPTY_PROMPT: El campo 'prompt' está vacío tras la sanitización.");
  }

  if (prompt.length > MAX_PROMPT_LENGTH) {
    reasons.push(`PROMPT_TOO_LARGE: Longitud ${prompt.length} supera el límite de ${MAX_PROMPT_LENGTH}.`);
  }

  if (!ALLOWED_MODES.has(mode)) {
    reasons.push(`INVALID_MODE: Modo '${mode}' no permitido en frontera.`);
  }

  if (reasons.length > 0) {
    return {
      verdict: "RECHAZADO",
      phase: "EX_ANTE",
      tenantId: ctx.tenantId,
      traceId: ctx.traceId,
      reasons,
      sanitizedPayload: null
    };
  }

  return {
    verdict: "VALIDADO",
    phase: "EX_ANTE",
    tenantId: ctx.tenantId,
    traceId: ctx.traceId,
    reasons: [],
    sanitizedPayload: {
      prompt,
      mode,
      tenantId: ctx.tenantId,
      traceId: ctx.traceId
    }
  };
}

export function validateExPost(output = {}) {
  const ctx = requireTenantContext();
  const reasons = [];

  const content = typeof output?.content === "string"
    ? sanitizeText(output.content)
    : "";

  if (!content) {
    reasons.push("EMPTY_OUTPUT: La salida generada no contiene contenido válido.");
  }

  if (output?.tenantId && output.tenantId !== ctx.tenantId) {
    reasons.push(`OUTPUT_TENANT_MISMATCH: Salida con tenant '${output.tenantId}' distinto a '${ctx.tenantId}'.`);
  }

  if (reasons.length > 0) {
    return {
      verdict: "RECHAZADO",
      phase: "EX_POST",
      tenantId: ctx.tenantId,
      traceId: ctx.traceId,
      reasons,
      sanitizedOutput: null
    };
  }

  return {
    verdict: "VALIDADO",
    phase: "EX_POST",
    tenantId: ctx.tenantId,
    traceId: ctx.traceId,
    reasons: [],
    sanitizedOutput: {
      content,
      tenantId: ctx.tenantId,
      traceId: ctx.traceId
    }
  };
}