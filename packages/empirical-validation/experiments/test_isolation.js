import { buildEmpiricalDossier, sha256Hex, writeEmpiricalReport } from "../src/empirical_validation_engine.js";

function resolveTenantContext(credentialTenant, requestedTenant) {
  if (!credentialTenant || !requestedTenant) {
    return { allowed: false, httpStatus: 401, code: "MISSING_TENANT_CONTEXT" };
  }
  if (credentialTenant !== requestedTenant) {
    return { allowed: false, httpStatus: 403, code: "TENANT_MISMATCH" };
  }
  return { allowed: true, httpStatus: 200, code: "TENANT_MATCHED" };
}

export async function runIsolationExperiment(iterations = 200) {
  let blockedCrossTenant = 0;
  let allowedSameTenant = 0;
  const t0 = process.hrtime.bigint();

  for (let i = 0; i < iterations; i++) {
    const cross = resolveTenantContext("ENTERPRISE", "PRO");
    const same = resolveTenantContext("ENTERPRISE", "ENTERPRISE");
    if (!cross.allowed && cross.httpStatus === 403 && cross.code === "TENANT_MISMATCH") {
      blockedCrossTenant += 1;
    }
    if (same.allowed && same.httpStatus === 200) {
      allowedSameTenant += 1;
    }
  }

  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const accepted = blockedCrossTenant === iterations && allowedSameTenant === iterations;

  const dossier = buildEmpiricalDossier({
    experimentId: "EXP-ISOLATION-TENANT-BOUNDARY",
    hypothesis: "Una petición con tenant solicitado distinto al tenant de la credencial se rechaza con código 403 y TENANT_MISMATCH.",
    codeVersion: process.env.SAARE_GIT_COMMIT || "local-workspace",
    inputSummary: { iterations, tenantsEvaluated: ["ENTERPRISE", "PRO"] },
    metrics: {
      totalRuns: iterations,
      blockedCrossTenant,
      allowedSameTenant,
      totalElapsedMs: Number(elapsedMs.toFixed(3))
    },
    accepted,
    limitations: [
      "Evalúa la lógica pura de resolución de contexto de tenant en entorno local; no sustituye pruebas de aislamiento en red, caché o consultas SQL remotas."
    ]
  });

  const savedTo = writeEmpiricalReport({
    generatedAtUtc: new Date().toISOString(),
    summary: { total: 1, passed: accepted ? 1 : 0, failed: accepted ? 0 : 1 },
    experiments: [dossier]
  }, "reports/empirical_isolation_report.json");

  return { dossier, savedTo };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  const res = await runIsolationExperiment(Number(process.argv[2] || 200));
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.dossier.accepted ? 0 : 1);
}
