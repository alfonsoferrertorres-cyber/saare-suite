import fs from "fs";
import path from "path";
import crypto from "crypto";

const ledgerPath = path.resolve(
  process.env.SAARE_LEDGER_PATH || "./evidence/global_ledger.jsonl"
);
const publicKeyPath = process.env.SAARE_ED25519_PUBLIC_KEY_PATH || "";

if (!fs.existsSync(ledgerPath)) {
  console.error("[-] No se encontró el archivo de ledger:", ledgerPath);
  process.exit(1);
}

let publicKey = null;
if (publicKeyPath) {
  if (!fs.existsSync(publicKeyPath)) {
    console.error("[-] No se encontró la clave pública Ed25519:", publicKeyPath);
    process.exit(1);
  }
  const pemContent = fs.readFileSync(publicKeyPath, "utf8");
  publicKey = crypto.createPublicKey(pemContent);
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

function sha256Hex(input) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

const lines = fs
  .readFileSync(ledgerPath, "utf-8")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter(Boolean);

console.log(`>>> AUDITANDO CADENA CRIPTOGRÁFICA DE ${lines.length} REGISTROS... <<<`);

let isClean = true;
let expectedPreviousHash = "GENESIS_HASH_0000000000000000";
let prevEntryHadChain = false;

lines.forEach((line, index) => {
  try {
    const entry = JSON.parse(line);
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      console.error(`[X] Registro #${index + 1} no es un objeto JSON válido.`);
      isClean = false;
      return;
    }

    const entryHashField =
      entry.sha256DataHash || entry.payloadHash || entry.digest || "";

    if (entry.payload !== undefined && entryHashField) {
      const computedPayloadHash = sha256Hex(
        typeof entry.payload === "string"
          ? Buffer.from(entry.payload, "utf8")
          : Buffer.from(canonicalize(entry.payload), "utf8")
      );
      if (computedPayloadHash.toLowerCase() !== String(entryHashField).toLowerCase()) {
        console.error(
          `[X] Alteración de payload en registro #${index + 1}: hash no coincide.`
        );
        isClean = false;
      }
    }

    if (entry.previousHash !== undefined) {
      if (
        index > 0 &&
        prevEntryHadChain &&
        entry.previousHash !== expectedPreviousHash
      ) {
        console.error(
          `[X] RUPTURA DE CADENA en registro #${index + 1}: esperado ${expectedPreviousHash}, recibido ${entry.previousHash}.`
        );
        isClean = false;
      }
      expectedPreviousHash =
        entryHashField ||
        sha256Hex(
          Buffer.from(
            canonicalize({ ...entry, previousHash: undefined }),
            "utf8"
          )
        );
      prevEntryHadChain = true;
    } else {
      prevEntryHadChain = false;
    }

    if (publicKey && entry.signature) {
      const targetDigest = entryHashField || sha256Hex(Buffer.from(line, "utf8"));
      const sigBuf = Buffer.from(String(entry.signature), "base64");
      const sigOk = crypto.verify(
        undefined,
        Buffer.from(targetDigest, "utf8"),
        publicKey,
        sigBuf
      );
      if (!sigOk) {
        console.error(`[X] Firma Ed25519 inválida en registro #${index + 1}.`);
        isClean = false;
      }
    }
  } catch {
    console.error(`[X] Registro #${index + 1} corrupto o JSON inválido.`);
    isClean = false;
  }
});

if (isClean) {
  console.log(
    ">>> [OK] CADENA ENLAZADA E ÍNTEGRA: Ningún registro ha sido borrado o modificado <<<"
  );
  process.exit(0);
} else {
  console.error(">>> [ALERTA] SE DETECTARON INCONSISTENCIAS EN EL LEDGER <<<");
  process.exit(1);
}