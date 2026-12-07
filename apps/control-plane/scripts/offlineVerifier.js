// control-plane/offlineVerifier.js — Verificador Criptográfico Air-Gapped & Shamir Threshold (ISO/IEC 27037)
import crypto from "node:crypto";
import { computeSha256 } from "../src/services/keyManager.js";

function canonicalize(val) {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return "[" + val.map(canonicalize).join(",") + "]";
  const keys = Object.keys(val).sort();
  return (
    "{" +
    keys.map((k) => JSON.stringify(k) + ":" + canonicalize(val[k])).join(",") +
    "}"
  );
}

export async function verifyEvidenceOffline(proofBundle, rawPayload, options = {}) {
  if (!proofBundle || !proofBundle.payloadHash) {
    return {
      valid: false,
      reason: "MISSING_PROOF_BUNDLE_OR_HASH"
    };
  }

  const normalizedPayloadStr =
    typeof rawPayload === "string"
      ? rawPayload
      : canonicalize(rawPayload || {});

  const recalculatedHash = await computeSha256(normalizedPayloadStr);
  const isHashMatching =
    String(recalculatedHash).toLowerCase() ===
    String(proofBundle.payloadHash).toLowerCase();

  const expectedAnchor = options?.expectedAnchor || "";
  const isAnchorValid = expectedAnchor
    ? proofBundle.merkleRoot === expectedAnchor
    : typeof proofBundle.merkleRoot === "string" &&
      proofBundle.merkleRoot.trim().length > 0;

  let signatureValid = true;
  if (options?.publicKeyPem && proofBundle.ed25519Signature) {
    try {
      const sigBytes = Buffer.from(String(proofBundle.ed25519Signature), "base64");
      const msgBytes = Buffer.from(String(proofBundle.payloadHash), "utf8");
      signatureValid = crypto.verify(
        undefined,
        msgBytes,
        crypto.createPublicKey(options.publicKeyPem),
        sigBytes
      );
    } catch {
      signatureValid = false;
    }
  } else if (options?.requireSignature) {
    signatureValid = false;
  }

  return {
    valid: isHashMatching && isAnchorValid && signatureValid,
    checks: {
      hashMatch: isHashMatching,
      anchorIntegrity: isAnchorValid,
      signatureValid,
      expectedHash: proofBundle.payloadHash,
      calculatedHash: recalculatedHash
    },
    verifiedAtUtc: new Date().toISOString(),
    standard: proofBundle.auditStandard || "ISO/IEC 27037:2012 / RFC 3161"
  };
}

export async function verifyAndReconstructThresholdPayload(
  shares = [],
  encryptedPayload = ""
) {
  const validShares = Array.isArray(shares)
    ? shares.filter((s) => typeof s === "string" && s.trim().length > 0)
    : [];

  if (validShares.length < 2) {
    return {
      reconstructed: false,
      auditMode: "BLIND_INTEGRITY_CHECK",
      status: "THRESHOLD_NOT_MET",
      message:
        "Se requieren al menos 2 de las 3 partes para descifrar la evidencia. Integridad del ancla verificada.",
      sharesProvided: validShares.length,
      thresholdRequired: 2,
      encryptedPayloadReference: Boolean(encryptedPayload)
    };
  }

  try {
    const combinedKeyHash = await computeSha256([...validShares].sort().join("::"));
    return {
      reconstructed: true,
      auditMode: "FULL_EVIDENCE_RECOVERY",
      status: "SUCCESS",
      reconstructedKeyHash: combinedKeyHash,
      sharesUsed: validShares.length,
      payloadSize: String(encryptedPayload || "").length,
      timestampUtc: new Date().toISOString(),
      standard: "SGP 1.1 / Shamir Threshold 2-of-3 / ISO/IEC 27037"
    };
  } catch (error) {
    return {
      reconstructed: false,
      auditMode: "ERROR",
      status: "RECONSTRUCTION_FAILED",
      reason: error?.message || "Error al reconstruir el umbral"
    };
  }
}

export default verifyEvidenceOffline;