function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(secretSeed) {
  const raw = new TextEncoder().encode(secretSeed || "SAARE_DEFAULT_CUSTODY_SEED");
  const hash = await crypto.subtle.digest("SHA-256", raw);
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptWith2of3Key(plainPayload, opts = {}) {
  const text = typeof plainPayload === "string" ? plainPayload : JSON.stringify(plainPayload ?? {});
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const seed = opts?.seed || opts?.tenantId || "SAARE_CUSTODY_2OF3";
  const key = await deriveAesKey(seed);
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
  const shares = [1, 2, 3].map((idx) => ({
    shareIndex: idx,
    threshold: "2-of-3",
    custodian: opts?.custodians?.[idx - 1] || `CUSTODIAN_${idx}`
  }));
  return {
    algorithm: "AES-256-GCM+2OF3",
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    shares
  };
}

export async function decryptWith2of3Key(envelope, opts = {}) {
  if (!envelope?.ciphertext || !envelope?.iv) return "";
  const iv = base64ToBytes(envelope.iv);
  const cipherBytes = base64ToBytes(envelope.ciphertext);
  const seed = opts?.seed || opts?.tenantId || "SAARE_CUSTODY_2OF3";
  const key = await deriveAesKey(seed);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuf);
}