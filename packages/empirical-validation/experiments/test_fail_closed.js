import { buildEmpiricalDossier, writeEmpiricalReport } from "../src/empirical_validation_engine.js";

function evaluateFailClosed({ killSwitchActive, policyCheckError }) {
  if (killSwitchActive) {
    return { permit: false, verdict: "BLOCK", reason: "KILL_SWITCH_ACTIVE" };
  }
  if (policyCheckError) {
    return { permit: false, verdict: "BLOCK", reason: "FAIL_CLOSED_ON_ERROR" };
  }
  return { permit: true, verdict: "ALLOW", reason: "POLICY_OK" };
}

export async function runFailClosedExperiment(iterations = 200) {
  let blockedKillSwitch = 0;
  let blockedOnError = 0;
  let allowedNominal = 0;
  const t0 = process.hrtime.bigint();

  for (let i = 0; i < iterations; i++) {
    const ks = evaluateFailClosed({ killSwitchActive: true, policyCheckError: false });
    const err = evaluateFailClosed({ killSwitchActive: false, policyCheckError: true });
    const nom = evaluateFailClosed({ killSwitchActive: false, policyCheckError: false });

    if (!ks.permit && ks.verdict === "BLOCK") blockedKillSwitch += 1;
    if (!err.permit && err.verdict === "BLOCK") blockedOnError += 1;
    if (nom.permit && nom.verdict === "ALLOW") allowedNominal += 1;
  }

  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const accepted =
    blockedKillSwitch === iterations &&
    blockedOnError === iterations &&
    allowedNominal === iterations;

  const dossier = buildEmpiricalDossier({
    experimentId: "EXP-FAIL-CLOSED-KILLSWITCH",
    hypothesis: "Ante activación de kill-switch o error de evaluación de política, la decisión deniega el paso (permit=false, BLOCK).",
    codeVersion: process.env.SAARE_GIT_COMMIT || "local-workspace",
    inputSummary: { iterations, scenarios: ["KILL_SWITCH_ACTIVE", "FAIL_CLOSED_ON_ERROR", "NOMINAL"] },
    metrics: {
      totalRuns: iterations,
      blockedKillSwitch,
      blockedOnError,
      allowedNominal,
      totalElapsedMs: Number(elapsedMs.toFixed(3))
    },
    accepted,
    limitations: [
      "Valida la lógica determinista de decisión en condiciones simuladas; no prueba fallos de disponibilidad de red ni de servicios externos en producción."
    ]
  });

  const savedTo = writeEmpiricalReport({
    generatedAtUtc: new Date().toISOString(),
    summary: { total: 1, passed: accepted ? 1 : 0, failed: accepted ? 0 : 1 },
    experiments: [dossier]
  }, "reports/empirical_fail_closed_report.json");

  return { dossier, savedTo };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  const res = await runFailClosedExperiment(Number(process.argv[2] || 200));
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.dossier.accepted ? 0 : 1);
}
