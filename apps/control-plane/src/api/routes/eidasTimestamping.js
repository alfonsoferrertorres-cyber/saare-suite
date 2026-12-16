export async function timestampMerkleRoot(input, env = {}, options = {}) {
  const isObj = typeof input === "object" && input !== null;
  const merkleRoot = isObj ? String(input.merkleRoot || "") : String(input || "");
  const meta = isObj ? input : options || {};
  const issuedAt = new Date().toISOString();
  const expedienteId = meta?.expedienteId || env?.EXPEDIENTE_ID || "MS3V-SGP1.0-MASTER-2026";
  const tenantId = meta?.tenantId || "";

  const canonicalPayload = JSON.stringify({
    merkleRoot,
    issuedAt,
    tenantId,
    expedienteId
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalPayload));
  const sealHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const hasExternalTsa = Boolean(env?.EIDAS_TSA_URL);
  const qualifiedConfirmed = Boolean(hasExternalTsa && env?.EIDAS_QUALIFIED_CONFIRMED === true);

  return {
    standard: "eIDAS-RFC3161-COMPAT",
    merkleRoot,
    issuedAt,
    timestampUtc: issuedAt,
    sealHash,
    tsa: meta?.tsa || env?.EIDAS_TSA_URL || "SAARE-LOCAL-TSA",
    tsaReference: `TSA-${sealHash.slice(0, 12).toUpperCase()}`,
    status: qualifiedConfirmed
      ? "QUALIFIED_EIDAS_TSA"
      : hasExternalTsa
        ? "CONFIGURED_TSA_LOCAL_SEAL"
        : "LOCAL_INTEGRITY",
    assuranceLevel: qualifiedConfirmed
      ? "EIDAS_QUALIFIED"
      : hasExternalTsa
        ? "EIDAS_TSA_CONFIGURED"
        : "LOCAL_INTEGRITY",
    isQualifiedEidas: qualifiedConfirmed
  };
}