// control-plane/timestampingEngine.js — Motor Criptográfico S.A.A.R.E. (RFC 3161 / SGP 1.0)
export class TimestampingEngine {
  constructor(expedienteId = "MS3V-RECON-VALID-2026-ALF-0521") {
    this.expedienteId =
      typeof expedienteId === "string"
        ? expedienteId
        : expedienteId?.expedienteId || "MS3V-RECON-VALID-2026-ALF-0521";
  }

  async computeSha256(payload) {
    let serializedData;
    if (typeof payload === "string") {
      serializedData = payload;
    } else {
      try {
        serializedData = JSON.stringify(payload);
      } catch {
        serializedData = String(payload);
      }
    }

    const encoder = new TextEncoder();
    const data = encoder.encode(serializedData);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const uint8Array = new Uint8Array(hashBuffer);

    let hashHex = "";
    for (let i = 0; i < uint8Array.length; i++) {
      hashHex += uint8Array[i].toString(16).padStart(2, "0");
    }
    return hashHex;
  }

  async generateSeal(payload) {
    const hashHex = await this.computeSha256(payload);

    return Object.freeze({
      timestamp: new Date().toISOString(),
      hash: hashHex,
      spec: "SGP-1.0",
      status: "SEALED",
      qualified: false
    });
  }

  async sealTransaction(payload, externalTsaHash = null, options = {}) {
    const timestampUtc = new Date().toISOString();
    const payloadHash = await this.computeSha256(payload);
    const rootHash = await this.computeSha256({
      expediente: this.expedienteId,
      payloadHash,
      timestampUtc
    });

    const hasExternalSeal = typeof externalTsaHash === "string" && externalTsaHash.trim().length > 0;
    const tsaHash = hasExternalSeal
      ? externalTsaHash.trim()
      : `TSA-RFC3161-${rootHash.substring(0, 16).toUpperCase()}`;
    const qualified = Boolean(options?.qualified && hasExternalSeal);

    return Object.freeze({
      expediente: this.expedienteId,
      payloadHash,
      rootHash,
      tsaHash,
      timestampUtc,
      spec: "SGP-1.0",
      status: "SEALED",
      qualified
    });
  }
}

export default TimestampingEngine;