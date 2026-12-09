// shamir2of3.js — Cifrado AES-256-GCM con reparto y reconstrucción real Shamir 2-of-3 sobre GF(256)

const GF256_POLY = 0x11b;
const GF256_EXP = new Uint8Array(256);
const GF256_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF256_EXP[i] = x;
    GF256_LOG[x] = i;
    const xTimes2 = ((x << 1) ^ ((x & 0x80) ? GF256_POLY : 0)) & 0xff;
    x = xTimes2 ^ x;
  }
  GF256_EXP[255] = GF256_EXP[0];
})();

function gfAdd(a, b) {
  return (a ^ b) & 0xff;
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF256_EXP[(GF256_LOG[a] + GF256_LOG[b]) % 255];
}

function gfDiv(a, b) {
  if (b === 0) throw new Error("División por cero en GF(256)");
  if (a === 0) return 0;
  return GF256_EXP[(GF256_LOG[a] - GF256_LOG[b] + 255) % 255];
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error("Participación Shamir en formato hexadecimal inválido.");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function splitSecret2of3(secretBytes) {
  const threshold = 2;
  const totalShares = 3;
  const shareBuffers = [1, 2, 3].map((index) => ({
    index,
    bytes: new Uint8Array(secretBytes.length)
  }));

  for (let byteIdx = 0; byteIdx < secretBytes.length; byteIdx++) {
    const secretByte = secretBytes[byteIdx];
    const slope = new Uint8Array(1);
    crypto.getRandomValues(slope);
    const a1 = slope[0];

    for (let s = 0; s < totalShares; s++) {
      const x = shareBuffers[s].index;
      shareBuffers[s].bytes[byteIdx] = gfAdd(secretByte, gfMul(a1, x));
    }
  }

  return shareBuffers.map((item) => ({
    index: item.index,
    threshold,
    totalShares,
    shareHex: bytesToHex(item.bytes)
  }));
}

function combineShares2of3(shares) {
  if (!Array.isArray(shares) || shares.length < 2) {
    throw new Error("Se requieren al menos 2 participaciones Shamir para reconstruir la clave.");
  }

  const pair = shares.slice(0, 2).map((sh) => {
    const idx = Number(sh?.shareIndex ?? sh?.index);
    const rawHex = sh?.shareHex ?? sh?.hex ?? sh?.value ?? "";
    const bytes = sh?.bytes instanceof Uint8Array ? sh.bytes : hexToBytes(rawHex);
    if (!Number.isInteger(idx) || idx < 1 || idx > 254 || bytes.length !== 32) {
      throw new Error("Participación Shamir inválida o de longitud distinta a 32 bytes.");
    }
    return { index: idx, bytes };
  });

  if (pair[0].index === pair[1].index) {
    throw new Error("Las dos participaciones deben tener índices distintos.");
  }

  const [s0, s1] = pair;
  const denom = gfAdd(s0.index, s1.index);
  const w0 = gfDiv(s1.index, denom);
  const w1 = gfDiv(s0.index, denom);

  const recoveredKey = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    recoveredKey[i] = gfAdd(gfMul(s0.bytes[i], w0), gfMul(s1.bytes[i], w1));
  }
  return recoveredKey;
}

export async function encryptWith2of3Key(plainPayload, opts = {}) {
  const text = typeof plainPayload === "string" ? plainPayload : JSON.stringify(plainPayload ?? {});
  const aesKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      aesKeyBytes,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );
    const cipherBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      new TextEncoder().encode(text)
    );

    const cipherBytes = new Uint8Array(cipherBuf);
    const rawShares = splitSecret2of3(aesKeyBytes);
    const shares = rawShares.map((item, idx) => ({
      shareIndex: item.index,
      index: item.index,
      threshold: "2-of-3",
      custodian: opts?.custodians?.[idx] || `CUSTODIAN_${idx + 1}`,
      shareHex: item.shareHex
    }));

    const ivHex = bytesToHex(iv);
    const ciphertextHex = bytesToHex(cipherBytes);
    const ivBase64 = bytesToBase64(iv);
    const ciphertextBase64 = bytesToBase64(cipherBytes);

    return {
      algorithm: "AES-256-GCM+SHAMIR-2OF3-GF256",
      iv: ivBase64,
      ciphertext: ciphertextBase64,
      ivHex,
      ciphertextHex,
      shares,
      custody: {
        threshold: 2,
        totalShares: 3,
        meta: {
          keyId: opts?.keyId || null,
          tenantId: opts?.tenantId || null
        },
        shares
      }
    };
  } finally {
    aesKeyBytes.fill(0);
  }
}

export async function decryptWith2of3Key(envelope, opts = {}) {
  const hasCipher = Boolean(envelope?.ciphertext || envelope?.ciphertextHex);
  const hasIv = Boolean(envelope?.iv || envelope?.ivHex);
  if (!hasCipher || !hasIv) {
    throw new Error("Sobre cifrado incompleto: faltan 'ciphertext'/'ciphertextHex' o 'iv'/'ivHex'.");
  }

  const sharesInput = Array.isArray(opts)
    ? opts
    : Array.isArray(opts?.shares)
      ? opts.shares
      : envelope?.shares;

  const aesKeyBytes = combineShares2of3(sharesInput);
  const iv = envelope?.iv ? base64ToBytes(envelope.iv) : hexToBytes(envelope.ivHex);
  const cipherBytes = envelope?.ciphertext
    ? base64ToBytes(envelope.ciphertext)
    : hexToBytes(envelope.ciphertextHex);

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      aesKeyBytes,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      cryptoKey,
      cipherBytes
    );
    return new TextDecoder().decode(plainBuf);
  } finally {
    aesKeyBytes.fill(0);
  }
}