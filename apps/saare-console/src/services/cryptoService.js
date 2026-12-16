// saare-console/src/services/cryptoService.js — Verificación criptográfica y de integridad S.A.A.R.E.

const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;
const HEX_STRING_REGEX = /^[a-fA-F0-9]+$/;

function getWebCrypto() {
  const cryptoObj = globalThis?.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) no disponible en este entorno.');
  }
  return cryptoObj;
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim().replace(/^0x/i, '');
  if (!clean || clean.length % 2 !== 0 || !HEX_STRING_REGEX.test(clean)) {
    throw new Error('Cadena hexadecimal inválida.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    out[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64ToBytes(b64) {
  const normalized = String(b64 || '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function decodeSignatureOrKeyBytes(input) {
  const raw = String(input || '').trim();
  if (!raw) {
    throw new Error('Material criptográfico vacío.');
  }
  if (raw.includes('-----BEGIN')) {
    const body = raw
      .replace(/-----BEGIN [^-]+-----/g, '')
      .replace(/-----END [^-]+-----/g, '')
      .replace(/\s+/g, '');
    return base64ToBytes(body);
  }
  if (HEX_STRING_REGEX.test(raw) && raw.length % 2 === 0) {
    return hexToBytes(raw);
  }
  return base64ToBytes(raw);
}

function encodeMessageBytes(message) {
  if (message instanceof Uint8Array) return message;
  if (message instanceof ArrayBuffer) return new Uint8Array(message);
  if (typeof message === 'string') {
    return new TextEncoder().encode(message);
  }
  return new TextEncoder().encode(JSON.stringify(message));
}

async function sha256Bytes(bytes) {
  const { subtle } = getWebCrypto();
  const digest = await subtle.digest('SHA-256', bytes);
  return new Uint8Array(digest);
}

export const CryptoService = {
  /**
   * Calcula el digest SHA-256 en hexadecimal minúsculas de una cadena o buffer.
   */
  async sha256Hex(data) {
    const bytes = encodeMessageBytes(data);
    const digest = await sha256Bytes(bytes);
    return bytesToHex(digest);
  },

  /**
   * Verifica criptográficamente una prueba de inclusión Merkle (SHA-256).
   * Soporta pasos como strings hex (orden lexicográfico) u objetos { position: 'left'|'right', hash }.
   */
  async verifyMerkleInclusion({ leafHash, proof = [], merkleRoot, sortPairs = true } = {}) {
    const cleanLeaf = String(leafHash || '').trim().toLowerCase();
    const cleanRoot = String(merkleRoot || '').trim().toLowerCase();

    if (!SHA256_HEX_REGEX.test(cleanLeaf) || !SHA256_HEX_REGEX.test(cleanRoot)) {
      return {
        isValid: false,
        verificationLevel: 'MERKLE_INCLUSION_INVALID',
        reason: 'leafHash y merkleRoot deben ser hashes SHA-256 válidos de 64 caracteres hexadecimales.'
      };
    }

    if (!Array.isArray(proof)) {
      return {
        isValid: false,
        verificationLevel: 'MERKLE_INCLUSION_INVALID',
        reason: 'La prueba de inclusión Merkle debe ser un array de nodos hermanos.'
      };
    }

    try {
      let currentBytes = hexToBytes(cleanLeaf);

      for (const step of proof) {
        const siblingHex =
          typeof step === 'string'
            ? step.trim().toLowerCase()
            : String(step?.hash || step?.digest || step?.value || '').trim().toLowerCase();

        if (!SHA256_HEX_REGEX.test(siblingHex)) {
          return {
            isValid: false,
            verificationLevel: 'MERKLE_INCLUSION_INVALID',
            reason: 'Nodo hermano inválido en la ruta de prueba Merkle.'
          };
        }

        const siblingBytes = hexToBytes(siblingHex);
        const position = typeof step === 'object' && step !== null
          ? String(step.position || step.side || '').toLowerCase()
          : '';

        let leftBytes;
        let rightBytes;

        if (position === 'left') {
          leftBytes = siblingBytes;
          rightBytes = currentBytes;
        } else if (position === 'right') {
          leftBytes = currentBytes;
          rightBytes = siblingBytes;
        } else if (sortPairs) {
          const currentHex = bytesToHex(currentBytes);
          if (currentHex <= siblingHex) {
            leftBytes = currentBytes;
            rightBytes = siblingBytes;
          } else {
            leftBytes = siblingBytes;
            rightBytes = currentBytes;
          }
        } else {
          leftBytes = currentBytes;
          rightBytes = siblingBytes;
        }

        const combined = new Uint8Array(leftBytes.length + rightBytes.length);
        combined.set(leftBytes, 0);
        combined.set(rightBytes, leftBytes.length);
        currentBytes = await sha256Bytes(combined);
      }

      const computedRoot = bytesToHex(currentBytes);
      const matched = computedRoot === cleanRoot;

      return {
        isValid: matched,
        verificationLevel: matched ? 'MERKLE_INCLUSION_VERIFIED' : 'MERKLE_INCLUSION_INVALID',
        computedRoot,
        merkleRoot: cleanRoot,
        reason: matched
          ? `Inclusión Merkle SHA-256 verificada criptográficamente (${cleanRoot.substring(0, 16)}...).`
          : `Raíz Merkle calculada (${computedRoot.substring(0, 16)}...) no coincide con merkleRoot (${cleanRoot.substring(0, 16)}...).`
      };
    } catch (error) {
      return {
        isValid: false,
        verificationLevel: 'ERROR',
        reason: `Error verificando inclusión Merkle: ${error?.message || 'Error interno'}`
      };
    }
  },

  /**
   * Verifica criptográficamente una firma Ed25519 (RFC 8032) usando Web Crypto API.
   * Acepta clave pública SPKI PEM o clave pública cruda de 32 bytes (hex o base64).
   */
  async verifyEd25519Signature({ publicKeyPem, message, signature } = {}) {
    try {
      const { subtle } = getWebCrypto();
      const keyBytes = decodeSignatureOrKeyBytes(publicKeyPem);
      const sigBytes = decodeSignatureOrKeyBytes(signature);
      const msgBytes = encodeMessageBytes(message);

      if (sigBytes.length !== 64) {
        return {
          isValid: false,
          verificationLevel: 'CRYPTO_SIGNATURE_INVALID',
          reason: `Longitud de firma Ed25519 inválida (${sigBytes.length} bytes; se esperaban 64).`
        };
      }

      const keyFormat = keyBytes.length === 32 ? 'raw' : 'spki';
      const cryptoKey = await subtle.importKey(
        keyFormat,
        keyBytes,
        { name: 'Ed25519' },
        false,
        ['verify']
      );

      const verified = await subtle.verify(
        { name: 'Ed25519' },
        cryptoKey,
        sigBytes,
        msgBytes
      );

      return {
        isValid: verified,
        verificationLevel: verified ? 'CRYPTO_SIGNATURE_VERIFIED' : 'CRYPTO_SIGNATURE_INVALID',
        reason: verified
          ? 'Firma Ed25519 verificada criptográficamente contra la clave pública.'
          : 'La firma Ed25519 no es válida para el mensaje y la clave pública proporcionados.'
      };
    } catch (error) {
      return {
        isValid: false,
        verificationLevel: 'ERROR',
        reason: `Fallo al verificar firma Ed25519: ${error?.message || 'Error interno'}`
      };
    }
  },

  /**
   * Evalúa la integridad de un registro o Proof Bundle:
   * - Realiza verificación criptográfica Ed25519 y/o Merkle cuando se aportan clave pública o ruta de prueba.
   * - En ausencia de material de cotejo externo, evalúa presencia y formato criptográfico.
   */
  async verifyMerkleIntegrity(telemetry, options = {}) {
    if (!telemetry || typeof telemetry !== 'object') {
      return {
        isValid: false,
        verificationLevel: 'NONE',
        reason: 'No hay telemetría o estructura válida disponible para verificar.'
      };
    }

    try {
      const bundle =
        telemetry.proofBundle && typeof telemetry.proofBundle === 'object'
          ? telemetry.proofBundle
          : telemetry;

      const root = String(
        telemetry.merkleRoot ||
          telemetry.merkle_root ||
          bundle.merkleRoot ||
          bundle.merkle_root ||
          telemetry.chainHash ||
          telemetry.ms3v_hash ||
          ''
      ).trim();

      const payloadHash = String(
        telemetry.payloadHash ||
          telemetry.payload_hash ||
          bundle.payloadHash ||
          bundle.payload_hash ||
          telemetry.bundle_sha256 ||
          ''
      ).trim();

      const signature = String(
        bundle.ed25519Signature ||
          bundle.ed25519_signature ||
          telemetry.ed25519Signature ||
          telemetry.ed25519_signature ||
          telemetry.signature ||
          telemetry.proof_block?.proof_chain?.ed25519_sig ||
          telemetry.evidence?.vaultProof ||
          ''
      ).trim();

      const publicKeyPem = String(
        options.publicKeyPem ||
          telemetry.publicKeyPem ||
          bundle.publicKeyPem ||
          ''
      ).trim();

      const signedMessage =
        options.signedMessage ??
        telemetry.signedMessage ??
        bundle.signedMessage ??
        payloadHash;

      if (publicKeyPem && signature && signedMessage) {
        const sigResult = await this.verifyEd25519Signature({
          publicKeyPem,
          message: signedMessage,
          signature
        });
        if (!sigResult.isValid) {
          return sigResult;
        }
      }

      const leafHash = String(
        options.leafHash || telemetry.leafHash || bundle.leafHash || ''
      ).trim();
      const merkleProof = options.proof || telemetry.proof || bundle.proof;

      if (leafHash && Array.isArray(merkleProof) && SHA256_HEX_REGEX.test(root)) {
        return await this.verifyMerkleInclusion({
          leafHash,
          proof: merkleProof,
          merkleRoot: root
        });
      }

      if (publicKeyPem && signature && signedMessage) {
        return {
          isValid: true,
          verificationLevel: 'CRYPTO_SIGNATURE_VERIFIED',
          merkleRoot: SHA256_HEX_REGEX.test(root) ? root : undefined,
          reason: 'Firma Ed25519 verificada criptográficamente contra clave pública.'
        };
      }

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