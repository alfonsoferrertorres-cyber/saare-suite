// packages/merkle-eidas/forensicBatchService.js Ã¢â‚¬â€ Orquestador Merkle + eIDAS + Custodia 2-de-3 + RFC 8785 JCS + HITL Multitenant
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

function normalizeTenantStrict(tenantId = "") {
  if (typeof tenantId !== "string") return "";
  const cleaned = tenantId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
  return /^[A-Z0-9_-]{2,32}$/.test(cleaned) ? cleaned : "";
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
  const cleanTenant = normalizeTenantStrict(tenantId);
  if (!cleanTenant) {
    throw new Error("TENANT_REQUIRED: Se requiere un tenantId vÃƒÂ¡lido para sellar un lote forense.");
  }

  const resolvedExpediente = resolveExpedienteId(expedienteId, env);
  const batchId = `BATCH-${cleanTenant}-${Date.now()}`;
  const createdAt = new Date().toISOString();

  const rawEvidences = Array.isArray(evidences) ? evidences : [];
  const scopedEvidences = rawEvidences.map((ev, index) => {
    const rawEvTenant = ev?.tenant_id || ev?.tenant || ev?.tenantId || "";
    const normalizedEvTenant = rawEvTenant ? normalizeTenantStrict(String(rawEvTenant)) : "";

    if (normalizedEvTenant && normalizedEvTenant !== cleanTenant) {
      const err = new Error(
        `TENANT_MISMATCH: La evidencia en posiciÃƒÂ³n ${index} pertenece a ${normalizedEvTenant}, no a ${cleanTenant}.`
      );
      err.code = "TENANT_MISMATCH";
      throw err;
    }

    return {
      ...ev,
      tenant_id: cleanTenant,
      tenantId: cleanTenant
    };
  });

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
  const leaves = Array.isArray(merkle?.leaves) ? merkle.leaves : [];
  leaves.forEach((leaf, idx) => {
    const evKey = leaf?.evidenceId ?? leaf?.id ?? `LEAF_${idx}`;
    proofsByEvidenceId[evKey] = {
      tenantId: cleanTenant,
      leafHash: leaf.leafHash,
      proof: leaf.proof,
      merkleRoot: merkle.merkleRoot
    };
  });

  const governanceSummary =
    legalGovernance && typeof legalGovernance === "object"
      ? { ...legalGovernance, tenantId: cleanTenant }
      : {
          tenantId: cleanTenant,
          aiIsResponsibleSubject: false,
          responsibilityChain: DEFAULT_RESPONSIBILITY_CHAIN,
          hitlRequired: true,
          hitlStatus: "PENDING_HUMAN_VERIFICATION"
        };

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

  const canonicalManifest = canonicalizeRfc8785(manifestToProtect);

  let custody2of3 = null;
  if (enable2of3Custody) {
    const encrypted = await encryptWith2of3Key(JSON.parse(canonicalManifest), {
      tenantId: cleanTenant,
      keyId: `KEY-${batchId}`
    });

    const threshold = encrypted?.custody?.threshold ?? 2;
    const totalShares = encrypted?.custody?.totalShares ?? encrypted?.shares?.length ?? 3;
    const shares = encrypted?.custody?.shares ?? encrypted?.shares ?? [];

    custody2of3 = {
      tenantId: cleanTenant,
      algorithm: encrypted.algorithm,
      threshold,
      totalShares,
      ivHex: encrypted.ivHex,
      ciphertextHex: encrypted.ciphertextHex,
      meta: encrypted?.custody?.meta ?? { keyId: `KEY-${batchId}`, tenantId: cleanTenant },
      shares
    };
  }

  return {
    batchId,
    tenantId: cleanTenant,
    expedienteId: resolvedExpediente,
    canonicalization: "RFC 8785 (JCS)",
    canonicalManifest,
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
  const cleanTenant = tenantId ? normalizeTenantStrict(tenantId) : null;
  if (tenantId && !cleanTenant) {
    throw new Error("TENANT_INVALID: El tenantId proporcionado no es vÃƒÂ¡lido.");
  }

  const valid = await verifyMerkleProof(leafHash, proof, merkleRoot);
  return {
    verified: valid,
    tenantId: cleanTenant,
    expedienteId: resolveExpedienteId(expedienteId, env),
    merkleRoot: String(merkleRoot || "").trim().toLowerCase(),
    leafHash: String(leafHash || "").trim().toLowerCase(),
    verifiedAt: new Date().toISOString()
  };
}

export async function unlockBatchManifest2of3(custody2of3, providedShares = [], expectedTenantId = null) {
  if (!custody2of3?.ivHex || !custody2of3?.ciphertextHex) {
    throw new Error("El paquete de custodia 2-de-3 estÃƒÂ¡ incompleto");
  }

  const requiredShares = custody2of3?.threshold ?? 2;
  if (!Array.isArray(providedShares) || providedShares.length < requiredShares) {
    throw new Error(`SHARES_INSUFFICIENT: Se requieren al menos ${requiredShares} fragmentos para desbloquear el lote.`);
  }

  const cleanExpected = expectedTenantId ? normalizeTenantStrict(expectedTenantId) : "";
  if (expectedTenantId && !cleanExpected) {
    throw new Error("TENANT_INVALID: El expectedTenantId proporcionado no es vÃƒÂ¡lido.");
  }

  const custodyTenant = custody2of3?.tenantId ? normalizeTenantStrict(custody2of3.tenantId) : "";
  if (cleanExpected && custodyTenant && custodyTenant !== cleanExpected) {
    const err = new Error(`TENANT_MISMATCH: El paquete de custodia pertenece a ${custodyTenant}, no a ${cleanExpected}`);
    err.code = "TENANT_MISMATCH";
    throw err;
  }

  const plainJson = await decryptWith2of3Key(
    {
      ivHex: custody2of3.ivHex,
      ciphertextHex: custody2of3.ciphertextHex
    },
    providedShares
  );

  const parsed = JSON.parse(plainJson);
  const parsedTenant = parsed?.tenantId ? normalizeTenantStrict(parsed.tenantId) : "";

  if (cleanExpected) {
    if (!parsedTenant) {
      const err = new Error(`TENANT_MISSING_IN_MANIFEST: El manifiesto descifrado no declara tenantId para validar ${cleanExpected}`);
      err.code = "TENANT_MISSING_IN_MANIFEST";
      throw err;
    }
    if (parsedTenant !== cleanExpected) {
      const err = new Error(`TENANT_MISMATCH: El lote pertenece a ${parsedTenant}, no a ${cleanExpected}`);
      err.code = "TENANT_MISMATCH";
      throw err;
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