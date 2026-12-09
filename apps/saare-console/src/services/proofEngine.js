// saare-console/src/services/proofEngine.js — Construcción y validación de paquetes probatorios S.A.A.R.E.
import { CryptoService } from './cryptoService';

function toCleanString(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

function toSafeIsoTimestamp(rawValue) {
  if (!rawValue) return new Date().toISOString();
  const parsed = new Date(rawValue);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

export class ProofEngine {
  static buildProofBundle(evidenceData = {}) {
    const safeData = evidenceData && typeof evidenceData === 'object' ? evidenceData : {};
    const proofBlock =
      safeData.proof_block && typeof safeData.proof_block === 'object'
        ? safeData.proof_block
        : {};
    const proofChain =
      proofBlock.proof_chain && typeof proofBlock.proof_chain === 'object'
        ? proofBlock.proof_chain
        : {};

    const decisionUpper = toCleanString(
      safeData.decision || safeData.final_decision || safeData.verdict
    ).toUpperCase();

    const isDeny =
      decisionUpper === 'DENY' ||
      decisionUpper === 'BLOCK' ||
      decisionUpper === 'RECHAZADO' ||
      decisionUpper === 'REJECTED';

    const payloadHash = toCleanString(
      safeData.payloadHash ||
        safeData.payload_hash ||
        safeData.hash ||
        safeData.chainHash ||
        safeData.chain_hash ||
        safeData.sha256 ||
        safeData.merkleRoot ||
        safeData.merkle_root
    );

    const merkleRoot = toCleanString(
      safeData.merkleRoot ||
        safeData.merkle_root ||
        proofBlock.merkle_root ||
        safeData.chainHash ||
        safeData.chain_hash
    );

    const ed25519Signature = toCleanString(
      safeData.cryptoSeal ||
        safeData.ed25519Signature ||
        safeData.ed25519_signature ||
        proofChain.ed25519_sig
    );

    const hasCryptographicMaterial = Boolean(merkleRoot || ed25519Signature);
    const defaultLevel = isDeny ? 'VERIFIED' : 'TESTED';

    return {
      version: '8.2.0',
      spec: 'SAARE Canonical Structural Resilience Standard',
      verdictId: toCleanString(
        safeData.verdictId ||
          safeData.evidenceId ||
          safeData.evidence_id ||
          safeData.traceId ||
          safeData.trace_id ||
          safeData.id
      ),
      payloadHash,
      ed25519Signature,
      merkleRoot,
      rfc3161Timestamp: toSafeIsoTimestamp(
        safeData.rfc3161Timestamp || safeData.timestamp || safeData.created_at
      ),
      claimLevel: toCleanString(safeData.claimLevel) || defaultLevel,
      verificationGraph: {
        hashAlgorithm: 'SHA-256',
        signatureAlgorithm: 'Ed25519 (RFC 8032)',
        tsaStandard: 'RFC 3161',
        independentVerifyStatus: hasCryptographicMaterial
          ? 'DIGEST_REGISTERED'
          : payloadHash
            ? 'PAYLOAD_HASH_ONLY'
            : 'PENDING'
      }
    };
  }

  static async verifyBundleIntegrity(bundle) {
    if (!bundle || typeof bundle !== 'object') {
      return {
        status: 'FAIL',
        reason: 'Estructura de Proof Bundle inexistente o vacía.'
      };
    }

    const targetBundle =
      bundle.proofBundle && typeof bundle.proofBundle === 'object'
        ? bundle.proofBundle
        : bundle;

    const merkleRoot = toCleanString(targetBundle.merkleRoot || targetBundle.merkle_root);
    const signature = toCleanString(
      targetBundle.ed25519Signature || targetBundle.ed25519_signature
    );
    const payloadHash = toCleanString(targetBundle.payloadHash || targetBundle.payload_hash);

    if (!merkleRoot && !signature && !payloadHash) {
      return {
        status: 'FAIL',
        reason:
          'Proof Bundle incompleto: faltan Merkle Root, firma Ed25519 y hash de carga.'
      };
    }

    if (typeof CryptoService?.verifyMerkleIntegrity !== 'function') {
      return {
        status: 'FAIL',
        reason: 'Servicio criptográfico no disponible para validar integridad.'
      };
    }

    const cryptoCheck = await CryptoService.verifyMerkleIntegrity({
      ...targetBundle,
      merkleRoot,
      ed25519Signature: signature,
      payloadHash
    });

    if (!cryptoCheck || cryptoCheck.isValid !== true) {
      return {
        status: 'FAIL',
        reason:
          cryptoCheck?.reason || 'Fallo en la validación de integridad criptográfica.'
      };
    }

    return {
      status: 'PASS',
      verificationLevel: cryptoCheck.verificationLevel || 'DIGEST_PRESENT',
      reason: cryptoCheck.reason || 'Integridad de paquete probatorio validada.'
    };
  }
}

export default ProofEngine;