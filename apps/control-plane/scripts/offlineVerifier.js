// control-plane/offlineVerifier.js — Verificador Criptográfico Air-Gapped & Shamir Threshold (ISO/IEC 27037)
import crypto from "node:crypto";
import { reconstructSecret2of3, hexToBytes } from "../../../packages/shamir-custody/shamir2of3.js";

function computeSha256Hex(input) {
  const buf = Buffer.isBuffer(input) || input instanceof Uint8Array
    ? input
    : Buffer.from(String(input ?? ""), "utf8");
  return crypto.createHash("sha256").update(buf).digest("hex");
}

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

function parseThresholdShare(rawShare) {
  if (rawShare && typeof rawShare === "object" && rawShare.index !== undefined && rawShare.shareHex) {
    return { index: Number(rawShare.index), shareHex: String(rawShare.shareHex).trim() };
  }
  if (typeof rawShare === "string" && rawShare.includes(":")) {
    const [idxPart, hexPart] = rawShare.split(":", 2);
    return { index: Number(idxPart.trim()), shareHex: hexPart.trim() };
  }
  throw new Error("Formato de share inválido: se espera { index, shareHex } o 'index:shareHex'");
}

function splitAesGcmCiphertext(ciphertextBytes) {
  if (!(ciphertextBytes instanceof Uint8Array) || ciphertextBytes.length <= 16) {
    throw new Error("Ciphertext AES-GCM inválido o demasiado corto");
  }
  const tagStart = ciphertextBytes.length - 16;
  return {
    encryptedBody: ciphertextBytes.subarray(0, tagStart),
    authTag: ciphertextBytes.subarray(tagStart)
  };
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

  const recalculatedHash = computeSha256Hex(normalizedPayloadStr);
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
  encryptedPayload = "",
  options = {}
) {
  const requiredThreshold = Number(options?.threshold) > 1 ? Number(options.threshold) : 2;
  const rawList = Array.isArray(shares) ? shares : [];

  const parsedShares = [];
  const seenIndices = new Set();
  for (const item of rawList) {
    if (!item || (typeof item === "string" && item.trim().length === 0)) continue;
    const parsed = parseThresholdShare(item);
    if (!Number.isInteger(parsed.index) || parsed.index < 1 || parsed.index > 255) {
      throw new Error(`Índice de share fuera de rango: ${parsed.index}`);
    }
    if (!seenIndices.has(parsed.index)) {
      seenIndices.add(parsed.index);
      parsedShares.push(parsed);
    }
  }

  if (parsedShares.length < requiredThreshold) {
    return {
      reconstructed: false,
      auditMode: "BLIND_INTEGRITY_CHECK",
      status: "THRESHOLD_NOT_MET",
      message: `Se requieren al menos ${requiredThreshold} de 3 fragmentos distintos para reconstruir la clave y descifrar.`,
      sharesProvided: parsedShares.length,
      thresholdRequired: requiredThreshold,
      encryptedPayloadReference: Boolean(encryptedPayload)
    };
  }

  const envelope =
    encryptedPayload && typeof encryptedPayload === "object"
      ? encryptedPayload
      : typeof encryptedPayload === "string" && encryptedPayload.trim().startsWith("{")
        ? JSON.parse(encryptedPayload)
        : null;

  if (!envelope?.ivHex || !envelope?.ciphertextHex) {
    return {
      reconstructed: false,
      auditMode: "ERROR",
      status: "RECONSTRUCTION_FAILED",
      reason: "Falta ivHex o ciphertextHex en encryptedPayload para descifrar con AES-256-GCM"
    };
  }

  let keyBytes = null;
  let ivBytes = null;
  let cipherBytes = null;

  try {
    keyBytes = reconstructSecret2of3(parsedShares.slice(0, requiredThreshold));
    if (keyBytes.length !== 32) {
      throw new Error(`Longitud de clave AES-256 inválida: ${keyBytes.length} bytes (se esperaban 32)`);
    }

    ivBytes = hexToBytes(envelope.ivHex);
    cipherBytes = hexToBytes(envelope.ciphertextHex);
    const { encryptedBody, authTag } = splitAesGcmCiphertext(cipherBytes);

    const decipher = crypto.createDecipheriv("aes-256-gcm", keyBytes, ivBytes);
    decipher.setAuthTag(authTag);

    const decryptedBuf = Buffer.concat([
      decipher.update(encryptedBody),
      decipher.final()
    ]);

    const plaintextUtf8 = decryptedBuf.toString("utf8");
    const reconstructedKeyHash = computeSha256Hex(Buffer.from(keyBytes).toString("hex"));

    decryptedBuf.fill(0);

    return {
      reconstructed: true,
      auditMode: "FULL_EVIDENCE_RECOVERY",
      status: "SUCCESS",
      reconstructedKeyHash,
      sharesUsed: requiredThreshold,
      plaintext: plaintextUtf8,
      timestampUtc: new Date().toISOString(),
      standard: "SGP 1.1 / Shamir Threshold 2-of-3 / AES-256-GCM / ISO/IEC 27037"
    };
  } catch (error) {
    return {
      reconstructed: false,
      auditMode: "ERROR",
      status: "RECONSTRUCTION_FAILED",
      reason: error?.message || "Error al reconstruir el umbral o descifrar AES-256-GCM"
    };
  } finally {
    if (keyBytes instanceof Uint8Array) keyBytes.fill(0);
    if (ivBytes instanceof Uint8Array) ivBytes.fill(0);
    if (cipherBytes instanceof Uint8Array) cipherBytes.fill(0);
    for (const s of parsedShares) {
      s.shareHex = "";
    }
  }
}

export default verifyEvidenceOffline;
