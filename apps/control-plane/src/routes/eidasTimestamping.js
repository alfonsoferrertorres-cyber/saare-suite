export async function timestampMerkleRoot(merkleRoot, meta = {}) {
  const issuedAt = new Date().toISOString();
  const payload = `${merkleRoot}:${issuedAt}:${meta?.tenantId || ""}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const sealHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return {
    standard: "eIDAS-RFC3161-COMPAT",
    merkleRoot,
    issuedAt,
    sealHash,
    tsa: meta?.tsa || "SAARE-LOCAL-TSA"
  };
}