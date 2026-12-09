// saare-console/src/services/cryptoService.js — Verificación criptográfica y de integridad S.A.A.R.E.

const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;
const HEX_STRING_REGEX = /^[a-fA-F0-9]+$/;

export const CryptoService = {
  /**
   * Evalúa la presencia y formato criptográfico de un sello o raíz Merkle en un registro.
   * Distingue entre hash/firma presente y prueba de inclusión criptográfica verificada.
   */
  async verifyMerkleIntegrity(telemetry) {
    if (!telemetry || typeof telemetry !== 'object') {
      return {
        isValid: false,
        verificationLevel: 'NONE',
        reason: 'No hay telemetría o estructura válida disponible para verificar.'
      };
    }

    try {
      const root = String(
        telemetry.merkleRoot ||
          telemetry.merkle_root ||
          telemetry.proofBundle?.merkleRoot ||
          telemetry.chainHash ||
          telemetry.ms3v_hash ||
          ''
      ).trim();

      const payloadHash = String(
        telemetry.payloadHash ||
          telemetry.payload_hash ||
          telemetry.proofBundle?.payloadHash ||
          ''
      ).trim();

      const signature = String(
        telemetry.proofBundle?.ed25519Signature ||
          telemetry.proof_block?.proof_chain?.ed25519_sig ||
          telemetry.evidence?.vaultProof ||
          ''
      ).trim();

      if (SHA256_HEX_REGEX.test(root)) {
        return {
          isValid: true,
          verificationLevel: 'DIGEST_PRESENT',
          merkleRoot: root,
          reason: `Huella SHA-256 presente (${root.substring(0, 16)}...). Requiere cotejo con lote sellado o prueba de inclusión para validez probatoria completa.`
        };
      }

      if (root.length >= 16 && HEX_STRING_REGEX.test(root)) {
        return {
          isValid: true,
          verificationLevel: 'DIGEST_PRESENT',
          merkleRoot: root,
          reason: `Identificador de integridad hexadecimal presente (${root.substring(0, 16)}...).`
        };
      }

      if (signature.length >= 16) {
        return {
          isValid: true,
          verificationLevel: 'SIGNATURE_PRESENT',
          reason:
            'Firma Ed25519 presente en el registro. Valide la firma contra clave pública o lote para cierre forense.'
        };
      }

      if (SHA256_HEX_REGEX.test(payloadHash)) {
        return {
          isValid: false,
          verificationLevel: 'PAYLOAD_HASH_ONLY',
          reason:
            'Solo consta hash de carga; falta raíz Merkle o firma criptográfica verificable.'
        };
      }

      return {
        isValid: false,
        verificationLevel: 'NONE',
        reason:
          'El registro de telemetría no contiene un Merkle Root ni una firma criptográfica verificable.'
      };
    } catch (error) {
      return {
        isValid: false,
        verificationLevel: 'ERROR',
        reason: `Fallo durante la comprobación de integridad criptográfica: ${
          error?.message || 'Error interno'
        }`
      };
    }
  }
};

export default CryptoService;