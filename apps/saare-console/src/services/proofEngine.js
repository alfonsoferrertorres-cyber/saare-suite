// saare-console/src/services/proofEngine.js — Construcción y validación de paquetes probatorios S.A.A.R.E.
import { CryptoService } from './cryptoService';

export class ProofEngine {
  static buildProofBundle(evidenceData = {}) {
    const safeData = evidenceData && typeof evidenceData === 'object' ? evidenceData : {};
    const isDeny =
      safeData.decision === 'DENY' ||
      safeData.verdict === 'RECHAZADO' ||
      safeData.verdict === 'REJECTED' ||
      safeData.final_decision === 'DENY';

    const payloadHash = String(
      safeData.payloadHash ||
        safeData.payload_hash ||
        safeData.merkleRoot ||
        safeData.merkle_root ||
        ''
    ).trim();

    const merkleRoot = String(
      safeData.merkleRoot ||
        safeData.merkle_root ||
        safeData.chainHash ||
        ''
    ).trim();

    const ed25519Signature = String(
      safeData.cryptoSeal ||
        safeData.ed25519Signature ||
        safeData.proof_block?.proof_chain?.ed25519_sig ||
        ''
    ).trim();

    const hasCryptographicMaterial = Boolean(merkleRoot || ed25519Signature);
    const defaultLevel = isDeny ? 'VERIFIED' : 'TESTED';

    return {
      version: '8.2.0',
      spec: 'SAARE Canonical Structural Resilience Standard',
      verdictId: String(safeData.verdictId || safeData.id || '').trim(),
      payloadHash,
      ed25519Signature,
      merkleRoot,
      rfc3161Timestamp: safeData.timestamp || new Date().toISOString(),
      claimLevel: safeData.claimLevel || defaultLevel,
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

    const merkleRoot = String(targetBundle.merkleRoot || '').trim();
    const signature = String(targetBundle.ed25519Signature || '').trim();
    const payloadHash = String(targetBundle.payloadHash || '').trim();

    if (!merkleRoot && !signature && !payloadHash) {
      return {
        status: 'FAIL',
        reason:
          'Proof Bundle incompleto: faltan Merkle Root, firma Ed25519 y hash de carga.'
      };
    }

    const cryptoCheck = await CryptoService.verifyMerkleIntegrity(targetBundle);
    if (!cryptoCheck.isValid) {
      return {
        status: 'FAIL',
        reason:
          cryptoCheck.reason || 'Fallo en la validación de integridad criptográfica.'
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