export const DECISIONS = Object.freeze({
  ALLOW: 'ALLOW',
  DENY: 'DENY',
  SANITIZED: 'SANITIZED',
  REVIEW: 'REVIEW'
});

function pickString(...values) {
  for (const val of values) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return '';
}

export function normalizeDecision(raw = {}, fallbackTenant = '') {
  const source = raw && typeof raw === 'object' ? raw : {};
  const enforcement =
    source.enforcement && typeof source.enforcement === 'object' ? source.enforcement : {};

  const rawDecision = pickString(
    enforcement.verdict,
    source.decision,
    source.verdict,
    source.action
  ).toUpperCase();

  const sanitized = Boolean(
    enforcement.sanitizedInRam ?? source.sanitizedInRam ?? source.sanitized
  );
  const blocked = Boolean(source.blocked);

  let decision = DECISIONS.ALLOW;
  if (blocked || rawDecision.includes('DENY') || rawDecision.includes('BLOCK')) {
    decision = DECISIONS.DENY;
  } else if (
    sanitized ||
    rawDecision.includes('SANITIZ') ||
    rawDecision.includes('REDACT') ||
    rawDecision.includes('DETOX')
  ) {
    decision = DECISIONS.SANITIZED;
  } else if (rawDecision.includes('REVIEW') || rawDecision.includes('HITL')) {
    decision = DECISIONS.REVIEW;
  }

  const tenantId = pickString(
    source.tenantId,
    source.tenant_id,
    source.tenant,
    fallbackTenant
  ).toUpperCase();

  const traceId = pickString(
    source.traceId,
    source.trace_id,
    source.evidenceId,
    source.evidence_id,
    enforcement.traceId
  );

  const hash = pickString(
    enforcement.ms3vIntegrityHash,
    source.hash,
    source.chainHash,
    source.chain_hash,
    source.evidence_hash
  );

  return {
    decision,
    rawDecision: rawDecision || decision,
    tenantId,
    traceId,
    hash,
    sanitized,
    latencyMs: Number(enforcement.latencyMs ?? source.latencyMs ?? source.latency_ms ?? 0) || 0,
    reason: pickString(source.reason, enforcement.reason, source.blockReason, source.message)
  };
}

export default normalizeDecision;