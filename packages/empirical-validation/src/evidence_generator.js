import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sha256Hex } from "./empirical_validation_engine.js";

export function ensureSigningKeyPair(keyDir = "evidence/keys") {
  const absDir = path.resolve(process.cwd(), keyDir);
  fs.mkdirSync(absDir, { recursive: true });
  const privPath = path.join(absDir, "empirical_ed25519_private.pem");
  const pubPath = path.join(absDir, "empirical_ed25519_public.pem");

  if (!fs.existsSync(privPath) || !fs.existsSync(pubPath)) {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    fs.writeFileSync(privPath, privateKey.export({ type: "pkcs8", format: "pem" }), "utf-8");
    fs.writeFileSync(pubPath, publicKey.export({ type: "spki", format: "pem" }), "utf-8");
  }

  return {
    privateKeyPem: fs.readFileSync(privPath, "utf-8"),
    publicKeyPem: fs.readFileSync(pubPath, "utf-8"),
    publicKeySha256: sha256Hex(fs.readFileSync(pubPath, "utf-8")),
    pubPath
  };
}

export function sealEvidenceBundle({
  reportFiles,
  outDir = "evidence/experiment_results",
  keyDir = "evidence/keys"
}) {
  const absOutDir = path.resolve(process.cwd(), outDir);
  fs.mkdirSync(absOutDir, { recursive: true });

  const entries = [];
  for (const rel of reportFiles) {
    const absFile = path.resolve(process.cwd(), rel);
    if (!fs.existsSync(absFile)) {
      throw new Error(`Missing report file: ${absFile}`);
    }
    const raw = fs.readFileSync(absFile);
    const parsed = JSON.parse(raw.toString("utf-8"));
    entries.push({
      file: rel.replace(/\\/g, "/"),
      bytes: raw.length,
      file_sha256: sha256Hex(raw),
      summary: parsed.summary || null,
      experiments: (parsed.experiments || []).map((e) => ({
        experiment_id: e.experiment_id,
        verdict: e.verdict,
        result_sha256: e.result_sha256
      }))
    });
  }

  const keys = ensureSigningKeyPair(keyDir);
  const manifestCore = {
    protocol: "SAARE",
    protocol_version: "5.0",
    sealed_at_utc: new Date().toISOString(),
    entries,
    signer: {
      algorithm: "Ed25519",
      public_key_path: keys.pubPath.replace(/\\/g, "/"),
      public_key_sha256: keys.publicKeySha256
    }
  };

  const payloadBuf = Buffer.from(JSON.stringify(manifestCore, null, 2), "utf-8");
  const bundleSha256 = createHash("sha256").update(payloadBuf).digest("hex");
  const signatureB64 = sign(null, payloadBuf, keys.privateKeyPem).toString("base64");
  const verified = verify(null, payloadBuf, keys.publicKeyPem, Buffer.from(signatureB64, "base64"));

  const bundleRecord = {
    ...manifestCore,
    bundle_sha256: bundleSha256,
    signature_ed25519_b64: signatureB64,
    signature_verified_on_creation: verified
  };

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "Z");
  const bundleFile = path.join(absOutDir, `evidence_bundle_${stamp}.json`);
  fs.writeFileSync(bundleFile, JSON.stringify(bundleRecord, null, 2), "utf-8");

  return { bundleFile, bundleRecord };
}
