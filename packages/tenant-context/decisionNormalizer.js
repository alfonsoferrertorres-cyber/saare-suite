// packages/tenant-context/decisionNormalizer.js
export function normalizeDecision(decision) {
  const val = String(decision || "").trim().toUpperCase();
  if (["DENY", "BLOCK", "BLOCKED", "RECHAZADO", "REJECTED"].includes(val)) {
    return "DENY";
  }
  if (["SANITIZED", "REDACT", "REDACTED"].includes(val)) {
    return "SANITIZED";
  }
  return "ALLOW";
}

export function decisionToLedgerVerdict(decision) {
  return normalizeDecision(decision) === "DENY" ? "RECHAZADO" : "VALIDADO";
}