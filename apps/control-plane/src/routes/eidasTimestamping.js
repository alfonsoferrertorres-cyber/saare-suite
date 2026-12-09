export async function timestampMerkleRoot(input, env = {}, options = {}) {
  const isObj = typeof input === "object" && input !== null;
  const merkleRoot = isObj ? String(input.merkleRoot || "") : String(input || "");
  const meta = isObj ? input : (options || {});
  const issuedAt = new Date().toISOString();
  const expedienteId = meta?.expedienteId || env?.EXPEDIENTE_ID || "MS3V-SGP1.0-MASTER-2026";
  const tenantId = meta?.tenantId || "";

  const payload = `${merkleRoot}:${issuedAt}:${tenantId}:${expedienteId}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const sealHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const hasExternalTsa = Boolean(env?.EIDAS_TSA_URL);

  return {
    standard: "eIDAS-RFC3161-COMPAT",
    merkleRoot,
    issuedAt,
    timestampUtc: issuedAt,
    sealHash,
    tsa: meta?.tsa || env?.EIDAS_TSA_URL || "SAARE-LOCAL-TSA",
    tsaReference: `TSA-${sealHash.slice(0, 12).toUpperCase()}`,
    status: hasExternalTsa ? "CONFIGURED_TSA_LOCAL_SEAL" : "LOCAL_INTEGRITY",
    assuranceLevel: hasExternalTsa ? "EIDAS_TSA_CONFIGURED" : "LOCAL_INTEGRITY",
    isQualifiedEidas: false
  };
}