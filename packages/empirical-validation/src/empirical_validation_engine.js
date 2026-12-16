import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

export function sha256Hex(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input ?? ""), "utf-8");
  return createHash("sha256").update(buf).digest("hex");
}

export function collectReproducibilityMeta(extra = {}) {
  return {
    timestampUtc: new Date().toISOString(),
    hostname: os.hostname(),
    platform: `${os.platform()} ${os.release()} (${os.arch()})`,
    nodeVersion: process.version,
    cwd: process.cwd(),
    ...extra
  };
}

export function buildEmpiricalDossier({
  experimentId,
  hypothesis,
  codeVersion,
  inputSummary,
  metrics,
  accepted,
  limitations = [],
  artifacts = []
}) {
  const dossier = {
    experiment_id: experimentId,
    hypothesis,
    code_version: codeVersion,
    environment: collectReproducibilityMeta(),
    input_summary: inputSummary,
    metrics,
    accepted: Boolean(accepted),
    verdict: accepted ? "PASS" : "FAIL",
    limitations,
    artifacts
  };
  const canonical = JSON.stringify(dossier, Object.keys(dossier).sort());
  dossier.result_sha256 = sha256Hex(canonical);
  return dossier;
}

export function writeEmpiricalReport(reportObj, outFile = "reports/empirical_validation_report.json") {
  const absPath = path.resolve(process.cwd(), outFile);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, JSON.stringify(reportObj, null, 2), "utf-8");
  return absPath;
}
