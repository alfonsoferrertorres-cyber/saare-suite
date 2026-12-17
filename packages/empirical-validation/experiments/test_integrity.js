import { buildEmpiricalDossier, sha256Hex, writeEmpiricalReport } from "../src/empirical_validation_engine.js";

export async function runIntegrityExperiment(iterations = 1000) {
  const samples = [];
  const t0 = process.hrtime.bigint();
  let detected = 0;

  for (let i = 0; i < iterations; i++) {
    const base = `SAARE-EVIDENCE-${i}`;
    const mutated = `${base}-TAMPERED`;
    const hBase = await sha256Hex(base);
    const hMut = await sha256Hex(mutated);
    if (hBase !== hMut) detected += 1;
    if (i < 5) samples.push({ index: i, hBase, hMut });
  }

  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const detectionRate = iterations > 0 ? (detected / iterations) * 100 : 0;

  const dossier = buildEmpiricalDossier({
    experimentId: "EXP-INTEGRITY-SHA256",
    hypothesis: "Cualquier alteración de byte en la muestra de prueba produce un hash SHA-256 distinto.",
    codeVersion: process.env.SAARE_GIT_COMMIT || "local-workspace",
    inputSummary: { iterations, samplePreview: samples },
    metrics: {
      totalRuns: iterations,
      detectedChanges: detected,
      detectionRatePercent: detectionRate,
      totalElapsedMs: Number(elapsedMs.toFixed(3))
    },
    accepted: detected === iterations,
    limitations: [
      "Valida unicidad de hash en el conjunto de prueba sintético; no garantiza ausencia de colisiones teóricas ni audita almacenamiento externo."
    ]
  });

  const report = {
    generatedAtUtc: new Date().toISOString(),
    summary: { total: 1, passed: dossier.accepted ? 1 : 0, failed: dossier.accepted ? 0 : 1 },
    experiments: [dossier]
  };
  const savedTo = writeEmpiricalReport(report);
  return { dossier, savedTo };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  const res = await runIntegrityExperiment(Number(process.argv[2] || 1000));
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.dossier.accepted ? 0 : 1);
}

