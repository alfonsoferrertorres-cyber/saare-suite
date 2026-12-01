import { requireTenantContext } from "@saare/tenant-context";

function canonicalize(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  const sortedKeys = Object.keys(value).sort();
  const entries = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`
  );
  return `{${entries.join(",")}}`;
}

export async function sha256Hex(input) {
  const canonicalText = typeof input === "string" ? input : canonicalize(input);
  const bytes = new TextEncoder().encode(canonicalText);
  const digestBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function buildAuditRecord({
  eventType,
  verdict = "VALIDADO",
  schemaVersion = "SGP 1.0",
  payload = {},
  previousHash = null,
  timestampUtc = new Date().toISOString()
}) {
  const ctx = requireTenantContext();

  if (!eventType || typeof eventType !== "string") {
    throw new Error("INVALID_EVENT_TYPE: Se requiere 'eventType' para registrar en el ledger.");
  }

  const payloadHash = await sha256Hex(payload);

  const recordCore = {
    eventType: eventType.trim().toUpperCase(),
    verdict: String(verdict).toUpperCase(),
    schemaVersion,
    tenantId: ctx.tenantId,
    traceId: ctx.traceId,
    actorId: ctx.actorId,
    timestampUtc,
    payloadHash,
    previousHash: previousHash || null
  };

  const entryHash = await sha256Hex(recordCore);

  return {
    ...recordCore,
    entryHash,
    appendOnly: true
  };
}