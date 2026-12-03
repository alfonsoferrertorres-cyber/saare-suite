// packages/merkle-eidas/forensicBatchService.js — Orquestador Merkle + eIDAS + Custodia 2-de-3 + RFC 8785 JCS + HITL Multitenant
import { buildMerkleBatch, verifyMerkleProof } from "./merkleTree.js";
import { timestampMerkleRoot } from "./eidasTimestamping.js";
import { encryptWith2of3Key, decryptWith2of3Key } from "../shamir-custody/shamir2of3.js";

const DEFAULT_EXPEDIENTE_REF = "MS3V-SGP1.0-MASTER-2026";
const DEFAULT_RESPONSIBILITY_CHAIN = [
  "ABOGADO_PROFESIONAL",
  "DESPACHO_EMPRESA",
  "PROVEEDOR_DESARROLLADOR",
  "CLIENTE_USUARIO"
];

export function canonicalizeRfc8785(val) {
  if (val === null || typeof val !== "object") {
    if (typeof val === "number" && Object.is(val, -0)) {
      return "0";
    }
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return "[" + val.map((item) => canonicalizeRfc8785(item)).join(",") + "]";
  }
  const keys = Object.keys(val).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalizeRfc8785(val[k])).join(",") + "}";
}

function normalizeTenant(tenantId = "") {
  return (
    String(tenantId || "DEFAULT_TENANT")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 32) || "DEFAULT_TENANT"
  );
}

export function resolveExpedienteId(explicitId, env = {}) {
  return (
    explicitId ||
    env?.EXPEDIENTE_ID ||
    env?.EIDAS_EXPEDIENTE_ID ||
    DEFAULT_EXPEDIENTE_REF
  );
}

export async function sealForensicBatch(
  { tenantId, evidences = [], enable2of3Custody = true, expedienteId = null, legalGovernance = null },
  env = {},
  options = {}
) {
  const cleanTenant = normalizeTenant(tenantId);
  const resolvedExpediente = resolveExpedienteId(expedienteId, env);
  const batchId = `BATCH-${cleanTenant}-${Date.now()}`;
  const createdAt = new Date().toISOString();

  const scopedEvidences = [];
  for (const ev of Array.isArray(evidences) ? evidences : []) {
    if (!ev || typeof ev !== "object") continue;
    const rawEvTenant = ev.tenant_id ?? ev.tenant ?? null;
    if (rawEvTenant !== null && String(rawEvTenant).trim() !== "") {
      if (normalizeTenant(rawEvTenant) !== cleanTenant) {
        continue;
      }
    }
    scopedEvidences.push({
      ...ev,
      tenant_id: cleanTenant,
      tenant: cleanTenant
    });
  }

  const merkle = await buildMerkleBatch(scopedEvidences);

  const timestampSeal = await timestampMerkleRoot(
    {
      merkleRoot: merkle.merkleRoot,
      tenantId: cleanTenant,
      expedienteId: resolvedExpediente,
      leafCount: merkle.leafCount
    },
    env,
    options
  );

  const proofsByEvidenceId = {};
  for (const leaf of merkle.leaves) {
    proofsByEvidenceId[leaf.evidenceId] = {
      tenantId: cleanTenant,
      leafHash: leaf.leafHash,
      proof: leaf.proof,
      merkleRoot: merkle.merkleRoot
    };
  }

  const governanceSummary = legalGovernance && typeof legalGovernance === "object"
    ? { ...legalGovernance, tenantId: cleanTenant }
    : {
        tenantId: cleanTenant,
        aiIsResponsibleSubject: false,
        responsibilityChain: DEFAULT_RESPONSIBILITY_CHAIN,
        hitlRequired: true,
        hitlStatus: "PENDING_HUMAN_VERIFICATION"
      };

  let custody2of3 = null;
  if (enable2of3Custody) {
    const manifestToProtect = {
      batchId,
      tenantId: cleanTenant,
      expedienteId: resolvedExpediente,
      canonicalization: "RFC 8785 (JCS)",
      merkleRoot: merkle.merkleRoot,
      leafCount: merkle.leafCount,
      legalGovernance: governanceSummary,
      timestampSeal,
      createdAt
    };

    const encrypted = await encryptWith2of3Key(manifestToProtect, {
      tenantId: cleanTenant,
      keyId: `KEY-${batchId}`
    });

    custody2of3 = {
      tenantId: cleanTenant,
      algorithm: encrypted.algorithm,
      threshold: encrypted.custody.threshold,
      totalShares: encrypted.custody.totalShares,
      ivHex: encrypted.ivHex,
      ciphertextHex: encrypted.ciphertextHex,
      meta: {
        ...(encrypted.custody.meta || {}),
        tenantId: cleanTenant
      },
      shares: encrypted.custody.shares
    };
  }

  return {
    batchId,
    tenantId: cleanTenant,
    expedienteId: resolvedExpediente,
    canonicalization: "RFC 8785 (JCS)",
    createdAt,
    leafCount: merkle.leafCount,
    merkleRoot: merkle.merkleRoot,
    legalGovernance: governanceSummary,
    timestampSeal,
    isQualifiedEidas: Boolean(timestampSeal?.isQualifiedEidas),
    assuranceLevel: timestampSeal?.assuranceLevel || "LOCAL_INTEGRITY",
    proofsByEvidenceId,
    custody2of3
  };
}

export async function verifyEvidenceInclusion(
  { tenantId = null, leafHash, proof = [], merkleRoot, expedienteId = null },
  env = {}
) {
  const valid = await verifyMerkleProof(leafHash, proof, merkleRoot);
  return {
    verified: valid,
    tenantId: tenantId ? normalizeTenant(tenantId) : null,
    expedienteId: resolveExpedienteId(expedienteId, env),
    merkleRoot: String(merkleRoot || "").trim().toLowerCase(),
    leafHash: String(leafHash || "").trim().toLowerCase(),
    verifiedAt: new Date().toISOString()
  };
}

export async function unlockBatchManifest2of3(custody2of3, providedShares = [], expectedTenantId = null) {
  if (!custody2of3?.ivHex || !custody2of3?.ciphertextHex) {
    throw new Error("El paquete de custodia 2-de-3 está incompleto");
  }
  const plainJson = await decryptWith2of3Key(
    {
      ivHex: custody2of3.ivHex,
      ciphertextHex: custody2of3.ciphertextHex
    },
    providedShares
  );
  const parsed = JSON.parse(plainJson);
  if (expectedTenantId) {
    const cleanExpected = normalizeTenant(expectedTenantId);
    const parsedTenant = normalizeTenant(parsed?.tenantId || custody2of3?.tenantId || "");
    if (parsedTenant && parsedTenant !== cleanExpected) {
      throw new Error(`TENANT_MISMATCH: El lote pertenece a ${parsedTenant}, no a ${cleanExpected}`);
    }
  }
  return parsed;
}

export default {
  sealForensicBatch,
  verifyEvidenceInclusion,
  unlockBatchManifest2of3,
  canonicalizeRfc8785,
  resolveExpedienteId
};