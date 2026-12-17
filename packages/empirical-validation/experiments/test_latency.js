import { buildEmpiricalDossier, sha256Hex, writeEmpiricalReport } from "../src/empirical_validation_engine.js";

function percentile(sortedValues, p) {
  if (!sortedValues.length) return 0;
  const idx = Math.ceil((p / 100) * sortedValues.length) - 1;
  return sortedValues[Math.max(0, Math.min(sortedValues.length - 1, idx))];
}

export async function runLatencyExperiment(iterations = 500, maxP95Ms = 5.0) {
  const samplesMs = [];

  for (let i = 0; i < iterations; i++) {
    const t0 = process.hrtime.bigint();
    const payload = JSON.stringify({ seq: i, tenant: "ENTERPRISE", marker: "SAARE-LATENCY" });
    await sha256Hex(payload);
    const dtMs = Number(process.hrtime.bigint() - t0) / 1e6;
    samplesMs.push(dtMs);
  }

  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avgMs = sum / sorted.length;
  const p50Ms = percentile(sorted, 50);
  const p95Ms = percentile(sorted, 95);
  const p99Ms = percentile(sorted, 99);
  const maxMs = sorted[sorted.length - 1] ?? 0;
  const accepted = p95Ms <= maxP95Ms;

  const dossier = buildEmpiricalDossier({
    experimentId: "EXP-LATENCY-HASH-LOCAL",
    hypothesis: "El cómputo local de digestión SHA-256 sobre cargas de prueba mantiene su percentil p95 por debajo del umbral fijado.",
    codeVersion: process.env.SAARE_GIT_COMMIT || "local-workspace",
    inputSummary: { iterations, thresholdP95Ms: maxP95Ms },
    metrics: {
      totalRuns: iterations,
      avgMs: Number(avgMs.toFixed(4)),
      p50Ms: Number(p50Ms.toFixed(4)),
      p95Ms: Number(p95Ms.toFixed(4)),
      p99Ms: Number(p99Ms.toFixed(4)),
      maxMs: Number(maxMs.toFixed(4)),
      thresholdP95Ms: maxP95Ms
    },
    accepted,
    limitations: [
      "Mide ejecución local en el equipo actual; no incluye latencia de red, TLS ni tiempo de ejecución en Cloudflare Workers o D1."
    ]
  });

  const savedTo = writeEmpiricalReport({
    generatedAtUtc: new Date().toISOString(),
    summary: { total: 1, passed: accepted ? 1 : 0, failed: accepted ? 0 : 1 },
    experiments: [dossier]
  }, "reports/empirical_latency_report.json");

  return { dossier, savedTo };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  const res = await runLatencyExperiment(
    Number(process.argv[2] || 500),
    Number(process.argv[3] || 5.0)
  );
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.dossier.accepted ? 0 : 1);
}

