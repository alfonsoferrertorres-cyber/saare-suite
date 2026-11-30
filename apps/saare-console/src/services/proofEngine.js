// saare-console/src/services/proofEngine.js — Construcción y validación de paquetes probatorios S.A.A.R.E.
import { CryptoService } from './cryptoService';

export class ProofEngine {
  static buildProofBundle(evidenceData = {}) {
    const isDeny =
      evidenceData.decision === 'DENY' ||
      evidenceData.verdict === 'RECHAZADO' ||
      evidenceData.verdict === 'REJECTED' ||
      evidenceData.final_decision === 'DENY';

    const payloadHash = String(
      evidenceData.payloadHash ||
        evidenceData.payload_hash ||
        evidenceData.merkleRoot ||
        evidenceData.merkle_root ||
        ''
    ).trim();

    const merkleRoot = String(
      evidenceData.merkleRoot ||
        evidenceData.merkle_root ||
        evidenceData.chainHash ||
        ''
    ).trim();

    const ed25519Signature = String(
      evidenceData.cryptoSeal ||
        evidenceData.ed25519Signature ||
        evidenceData.proof_block?.proof_chain?.ed25519_sig ||
        ''
    ).trim();

    const hasCryptographicMaterial = Boolean(merkleRoot || ed25519Signature);
    const defaultLevel = isDeny ? 'VERIFIED' : 'TESTED';

    return {
      version: '8.2.0',
      spec: 'SAARE Canonical Structural Resilience Standard',
      verdictId: evidenceData.verdictId || evidenceData.id || '',
      payloadHash,
      ed25519Signature,
      merkleRoot,
      rfc3161Timestamp: evidenceData.timestamp || new Date().toISOString(),
      claimLevel: evidenceData.claimLevel || defaultLevel,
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
        reason: 'Proof Bundle incompleto: faltan Merkle Root, firma Ed25519 y hash de carga.'
      };
    }

    const cryptoCheck = await CryptoService.verifyMerkleIntegrity(targetBundle);
    if (!cryptoCheck.isValid) {
      return {
        status: 'FAIL',
        reason: cryptoCheck.reason || 'Fallo en la validación de integridad criptográfica.'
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