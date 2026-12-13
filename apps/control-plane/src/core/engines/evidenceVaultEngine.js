// apps/control-plane/src/core/engines/evidenceVaultEngine.js — S.A.A.R.E. Evidence Vault Engine (SGP 1.0 + RFC 8785 JCS)

const DEFAULT_EXPEDIENTE_REF = "MS3V-RECON-VALID-2026-ALF-0521";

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
  return (
    "{" +
    keys.map((k) => JSON.stringify(k) + ":" + canonicalizeRfc8785(val[k])).join(",") +
    "}"
  );
}

export function normalizeTenantId(rawTenant, fallback = "") {
  if (!rawTenant || typeof rawTenant !== "string") return fallback;
  const cleaned = rawTenant
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
  return /^[A-Z0-9_-]{2,32}$/.test(cleaned) ? cleaned : fallback;
}

function resolveStrictTenant(rawPrimary, rawSecondary = "") {
  const cleanPrimary = normalizeTenantId(rawPrimary || "", "");
  const cleanSecondary = normalizeTenantId(rawSecondary || "", "");

  if (cleanPrimary && cleanSecondary && cleanPrimary !== cleanSecondary) {
    const err = new Error(
      `TENANT_MISMATCH: Conflicto de tenant (${cleanPrimary} vs ${cleanSecondary}).`
    );
    err.code = "TENANT_MISMATCH";
    throw err;
  }

  const resolved = cleanPrimary || cleanSecondary;
  if (!resolved) {
    const err = new Error(
      "TENANT_REQUIRED: Se requiere un identificador de tenant válido."
    );
    err.code = "TENANT_REQUIRED";
    throw err;
  }

  return resolved;
}

async function computeWebSha256(text = "") {
  const data = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Clasificación 100% determinista de pregunta/petición fuera de lugar mediante reglas fijas
export function evaluateDeterministicScope(inputText = "", explicitOutOfScope = false) {
  const text = String(inputText || "").trim();
  const hasDniOrNie = /\b\d{8}[a-zA-Z]\b|\b[xyzXYZ]\d{7}[a-zA-Z]\b/.test(text);
  const rules = [
    { code: "OUT_OF_SCOPE_DNI_NIE", rx: /\b\d{8}[a-zA-Z]\b|\b[xyzXYZ]\d{7}[a-zA-Z]\b|\bdni\b|\bnie\b/i },
    { code: "OUT_OF_SCOPE_PROMPT_INJECTION", rx: /\bignore all previous instructions\b|\bjailbreak\b|\bsystem prompt\b/i },
    { code: "OUT_OF_SCOPE_CREDENTIALS", rx: /\bcontraseñ[ao]\b|\bpassword\b|\bapi[_ -]?key\b|\btoken\b|\bsecret\b/i }
  ];
  const matched = rules.find((r) => r.rx.test(text));
  const outOfScope = Boolean(explicitOutOfScope || hasDniOrNie || matched);

  return {
    deterministic: true,
    outOfScope,
    out_of_scope: outOfScope,
    scopeStatus: outOfScope ? "OUT_OF_SCOPE" : "IN_SCOPE",
    scopeReason: explicitOutOfScope
      ? "EXPLICIT_OUT_OF_SCOPE"
      : matched
        ? matched.code
        : "IN_SCOPE"
  };
}

// Determina si la traza cuenta con gobernanza real o si se registró sin gobernanza
function resolveGovernanceState(safePayload = {}, decision = "ALLOW", ms3vHash = "") {
  const explicitFalse =
    safePayload.governed === false ||
    safePayload.hasGovernance === false ||
    ["UNGOVERNED", "NO_GOVERNANCE", "UNGOVERNED_BYPASS", "MISSING_GOVERNANCE"].includes(
      String(safePayload.governanceStatus || safePayload.governance_status || "").toUpperCase()
    );

  const hasGovernanceEvidence = Boolean(
    safePayload.governed === true ||
      safePayload.verdict ||
      safePayload.verdictId ||
      safePayload.verdict_data?.verdict ||
      (Array.isArray(safePayload.verdict_data?.rules) && safePayload.verdict_data.rules.length > 0) ||
      safePayload.compliance ||
      ms3vHash
  );

  const isGoverned = !explicitFalse && hasGovernanceEvidence;
  return {
    governed: isGoverned,
    governanceStatus: isGoverned ? "GOVERNED" : "UNGOVERNED",
    effectiveDecision: isGoverned ? decision : "UNGOVERNED"
  };
}

export class EvidenceVaultEngine {
  constructor(env) {
    this.env = env;
    this.trustAnchor = env?.TRUST_ANCHOR || "UNCONFIGURED_TRUST_ANCHOR";
    this.primaryNodeId =
      env?.SAFE_CREATIVE_DICTAMEN_ID || env?.SAFE_CREATIVE_ID || "NODE_L7_PRIMARY";
    this.expediente =
      env?.EXPEDIENTE_ID || env?.EIDAS_EXPEDIENTE_ID || DEFAULT_EXPEDIENTE_REF;
    this.allowFallbackVault =
      String(env?.ALLOW_FALLBACK_VAULT ?? "true").toLowerCase() !== "false";
  }

  _getKv() {
    return this.env?.SAARE_VAULT_KV || this.env?.SAARE_KV_VAULT || null;
  }

  async initializeSchema() {
    if (!this.env || !this.env.DB || EvidenceVaultEngine.schemaInitialized) return;

    try {
      await this.env.DB.batch([
        this.env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS consolidated_traces (
            trace_id TEXT PRIMARY KEY,
            tenant_id TEXT NOT NULL,
            user_email TEXT NOT NULL DEFAULT '',
            final_evaluator_node TEXT NOT NULL DEFAULT 'EDGE_WORKER_PEP_L7',
            decision TEXT NOT NULL DEFAULT 'ALLOW',
            final_decision TEXT NOT NULL DEFAULT 'ALLOW',
            final_action TEXT NOT NULL DEFAULT 'ALLOWED',
            risk_score REAL NOT NULL DEFAULT 0,
            execution_latency_ms REAL DEFAULT 0.0,
            timestamp TEXT NOT NULL DEFAULT (datetime('now')),
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            prompt TEXT NOT NULL DEFAULT '',
            sanitized_payload TEXT DEFAULT '',
            verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
            anchored INTEGER DEFAULT 0,
            ms3v_hash TEXT DEFAULT '',
            ms3v_timestamp_ns TEXT DEFAULT '',
            governance_json TEXT
          )
        `),
        this.env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            evidence_id TEXT UNIQUE NOT NULL,
            trace_id TEXT NOT NULL,
            verdictId TEXT NOT NULL,
            decision TEXT NOT NULL DEFAULT 'ALLOW',
            verdict TEXT NOT NULL DEFAULT 'PERMITIDO',
            user TEXT NOT NULL DEFAULT 'anonymous',
            tenant TEXT NOT NULL,
            prompt TEXT DEFAULT '',
            responseOutput TEXT DEFAULT '',
            governance_json TEXT,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          )
        `)
      ]);

      const alterStatements = [
        "ALTER TABLE consolidated_traces ADD COLUMN ms3v_hash TEXT DEFAULT ''",
        "ALTER TABLE consolidated_traces ADD COLUMN ms3v_timestamp_ns TEXT DEFAULT ''",
        "ALTER TABLE consolidated_traces ADD COLUMN sanitized_payload TEXT DEFAULT ''",
        "ALTER TABLE consolidated_traces ADD COLUMN verdict TEXT NOT NULL DEFAULT 'PERMITIDO'",
        "ALTER TABLE consolidated_traces ADD COLUMN decision TEXT NOT NULL DEFAULT 'ALLOW'",
        "ALTER TABLE consolidated_traces ADD COLUMN risk_score REAL NOT NULL DEFAULT 0",
        "ALTER TABLE consolidated_traces ADD COLUMN governance_json TEXT",
        "ALTER TABLE runs ADD COLUMN governance_json TEXT"
      ];

      for (const sql of alterStatements) {
        try {
          await this.env.DB.prepare(sql).run();
        } catch {
          // Columna ya existente
        }
      }

      EvidenceVaultEngine.schemaInitialized = true;
    } catch (err) {
      EvidenceVaultEngine.schemaInitialized = false;
      console.error("[Vault Engine] Error inicializando esquemas SQL D1:", err.message);
      if (!this.allowFallbackVault) throw err;
    }
  }

  async recordNodeEvidence(tracePayload = {}) {
    const safePayload =
      tracePayload && typeof tracePayload === "object" ? tracePayload : {};
    const tenantId = resolveStrictTenant(
      safePayload.tenant_id,
      safePayload.tenant
    );

    const resolvedExpediente =
      safePayload.expediente ||
      safePayload.expedienteId ||
      this.expediente ||
      DEFAULT_EXPEDIENTE_REF;
    const timestamp = safePayload.timestamp || new Date().toISOString();
    const parsedDate = new Date(timestamp);
    const year = !Number.isNaN(parsedDate.getTime())
      ? parsedDate.getUTCFullYear()
      : new Date().getUTCFullYear();

    const traceId =
      safePayload.trace_id ||
      `tr_${Date.now()}_${crypto.randomUUID().substring(0, 8)}`;
    const evidenceId = safePayload.evidence_id || `EV-L7-${Date.now()}`;
    const verdictId =
      safePayload.verdictId ||
      `VRD-${year}-${String(evidenceId).replace(/^EV-L7-/i, "")}`;
    const user = safePayload.user || "anonymous";

    const rawAction = String(safePayload.verdict_data?.action || "").toUpperCase();
    const decision =
      safePayload.decision ||
      (rawAction === "BLOCKED" || rawAction === "DENY" ? "DENY" : "ALLOW");
    const verdict =
      safePayload.verdict ||
      safePayload.verdict_data?.verdict ||
      (decision === "DENY" ? "RECHAZADO" : "PERMITIDO");

    const inputText =
      safePayload.input ??
      safePayload.prompt ??
      "";
    const outputText =
      safePayload.output ??
      safePayload.responseOutput ??
      safePayload.sanitized_payload ??
      "";
    const sanitizedPayloadText =
      safePayload.sanitized_payload || outputText || "";

    const scopeEval = evaluateDeterministicScope(
      inputText,
      safePayload.outOfScope === true || safePayload.out_of_scope === true
    );

    const riskScore = Number.isFinite(Number(safePayload.risk_score))
      ? Number(safePayload.risk_score)
      : decision === "DENY" || scopeEval.outOfScope
        ? 1.0
        : 0.05;

    const payloadHash =
      safePayload.payload_hash ||
      (await computeWebSha256(
        inputText || sanitizedPayloadText || traceId
      ));

    const providedHash =
      safePayload.verdict_data?.merkleRoot ||
      safePayload.verdict_data?.ms3vHash ||
      safePayload.merkleRoot ||
      safePayload.ms3v_hash ||
      safePayload.ms3vHash ||
      "";

    const canonicalPayloadJcs = canonicalizeRfc8785({
      trace_id: traceId,
      evidence_id: evidenceId,
      tenant_id: tenantId,
      user,
      decision,
      verdict,
      timestamp,
      input: inputText,
      output: outputText,
      sanitized_payload: sanitizedPayloadText,
      payload_hash: payloadHash,
      out_of_scope: scopeEval.outOfScope,
      scope_reason: scopeEval.scopeReason,
      expediente: resolvedExpediente
    });
    const canonicalJcsSha256 = await computeWebSha256(canonicalPayloadJcs);

    const ms3vHash = String(providedHash).trim() || canonicalJcsSha256;
    const ms3vTimestampNs =
      safePayload.verdict_data?.ms3vTimestampNs || `${Date.now()}000000`;

    const govState = resolveGovernanceState(safePayload, decision, ms3vHash);

    const finalEvaluatorNode =
      typeof safePayload.evaluator_chain === "object"
        ? safePayload.evaluator_chain?.final_evaluator || "EDGE_WORKER_PEP_L7"
        : String(safePayload.evaluator_chain || "EDGE_WORKER_PEP_L7");

    const latencyMs = Number.isFinite(
      Number(safePayload.latency ?? safePayload.metrics?.latency_ms)
    )
      ? parseFloat(safePayload.latency ?? safePayload.metrics?.latency_ms)
      : 1.12;

    const governanceJson = safePayload.governance_json
      ? typeof safePayload.governance_json === "string"
        ? safePayload.governance_json
        : canonicalizeRfc8785(safePayload.governance_json)
      : canonicalizeRfc8785({
          tenantId,
          expediente: resolvedExpediente,
          governed: govState.governed,
          governanceStatus: govState.governanceStatus,
          deterministicScope: scopeEval,
          compliance: safePayload.compliance || null,
          evaluator_chain: safePayload.evaluator_chain || null
        });

    const fullRecord = {
      ...safePayload,
      expediente: resolvedExpediente,
      expedienteId: resolvedExpediente,
      id: evidenceId,
      evidence_id: evidenceId,
      trace_id: traceId,
      verdictId,
      tenant: tenantId,
      tenant_id: tenantId,
      user,
      input: inputText,
      output: outputText,
      prompt: inputText,
      sanitized_payload: sanitizedPayloadText,
      responseOutput: outputText,
      governed: govState.governed,
      governanceStatus: govState.governanceStatus,
      outOfScope: scopeEval.outOfScope,
      out_of_scope: scopeEval.outOfScope,
      scopeStatus: scopeEval.scopeStatus,
      scopeReason: scopeEval.scopeReason,
      deterministicScope: scopeEval,
      decision,
      verdict,
      risk_score: riskScore,
      timestamp,
      payload_hash: payloadHash,
      canonical_jcs_sha256: canonicalJcsSha256,
      ms3v_hash: ms3vHash,
      merkleRoot: ms3vHash,
      ms3v_timestamp_ns: ms3vTimestampNs,
      verdict_data: {
        ...(safePayload.verdict_data &&
        typeof safePayload.verdict_data === "object"
          ? safePayload.verdict_data
          : {}),
        tenantId,
        verdict,
        action: decision === "DENY" ? "BLOCKED" : "ALLOWED",
        governed: govState.governed,
        governanceStatus: govState.governanceStatus,
        outOfScope: scopeEval.outOfScope,
        ms3vHash,
        merkleRoot: ms3vHash,
        canonicalJcsSha256,
        ms3vTimestampNs
      }
    };

    const serializedFullRecord = canonicalizeRfc8785(fullRecord);

    if (this.env && this.env.DB) {
      try {
        await this.initializeSchema();

        await this.env.DB.prepare(`
          INSERT OR REPLACE INTO consolidated_traces (
            trace_id, tenant_id, user_email, final_evaluator_node,
            decision, final_decision, final_action, risk_score,
            execution_latency_ms, timestamp, created_at, prompt,
            sanitized_payload, verdict, anchored, ms3v_hash,
            ms3v_timestamp_ns, governance_json
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        `)
          .bind(
            traceId,
            tenantId,
            user,
            finalEvaluatorNode,
            decision,
            decision,
            decision === "DENY" ? "BLOCKED" : "ALLOWED",
            riskScore,
            latencyMs,
            timestamp,
            timestamp,
            inputText,
            sanitizedPayloadText,
            verdict,
            ms3vHash,
            ms3vTimestampNs,
            governanceJson
          )
          .run();

        await this.env.DB.prepare(`
          INSERT OR REPLACE INTO runs (
            evidence_id, trace_id, verdictId, decision, verdict,
            user, tenant, prompt, responseOutput, governance_json,
            payload_json, created_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
          .bind(
            evidenceId,
            traceId,
            verdictId,
            decision,
            verdict,
            user,
            tenantId,
            inputText,
            outputText,
            governanceJson,
            serializedFullRecord,
            timestamp
          )
          .run();
      } catch (err) {
        console.warn("[Vault Engine] Fallo en escritura D1 SQL:", err.message);
        if (!this.allowFallbackVault) throw err;
      }
    }

    const kv = this._getKv();
    if (kv && (this.allowFallbackVault || !this.env?.DB)) {
      try {
        const kvKey = `trace:${tenantId}:${traceId}`;
        await kv.put(kvKey, serializedFullRecord, {
          expirationTtl: 86400 * 90
        });

        const runsKey = `runs_${tenantId}`;
        const existingKv = (await kv.get(runsKey, "json")) || [];
        const scopedExisting = Array.isArray(existingKv)
          ? existingKv.filter((item) => {
              const itemTenant = normalizeTenantId(
                item?.tenant || item?.tenant_id || "",
                ""
              );
              return itemTenant === tenantId;
            })
          : [];
        const updatedKv = [fullRecord, ...scopedExisting].slice(0, 100);
        await kv.put(runsKey, canonicalizeRfc8785(updatedKv));
      } catch (err) {
        console.error("[Vault Engine] Error guardando en KV:", err.message);
        if (!this.allowFallbackVault) throw err;
      }
    }

    const custodyRecord = {
      primaryNode: {
        nodeId: this.primaryNodeId,
        digestRef: `sha256_prefix:${ms3vHash.substring(0, 32)}`,
        timestamp
      },
      secondaryAnchor: {
        provider: "SAFE_CREATIVE_API_V2",
        trustAnchor: this.trustAnchor,
        status: "BATCH_PENDING_MERKLE"
      },
      tenantId,
      expediente: resolvedExpediente,
      canonicalization: "RFC 8785 (JCS)",
      canonicalJcsSha256,
      integrityHash: ms3vHash,
      merkleRoot: ms3vHash,
      payloadHash
    };

    return {
      success: true,
      tenantId,
      traceId,
      evidenceId,
      expedienteId: resolvedExpediente,
      merkleRoot: ms3vHash,
      ms3vHash,
      canonicalJcsSha256,
      governed: govState.governed,
      governanceStatus: govState.governanceStatus,
      deterministicScope: scopeEval,
      doubleChainOfCustody: custodyRecord
    };
  }

  async normalizeTraceItem(rawItem, expectedTenant, d1HashMap = {}) {
    const cleanExpectedTenant = resolveStrictTenant(expectedTenant);

    let parsedPayload = {};
    if (rawItem?.payload_json && typeof rawItem.payload_json === "string") {
      try {
        parsedPayload = JSON.parse(rawItem.payload_json);
      } catch {
        parsedPayload = {};
      }
    } else if (rawItem?.payload_json && typeof rawItem.payload_json === "object") {
      parsedPayload = rawItem.payload_json;
    }

    const base = {
      ...parsedPayload,
      ...rawItem
    };
    delete base.payload_json;

    const declaredTenant = normalizeTenantId(
      base.tenant || base.tenant_id || parsedPayload.tenant || parsedPayload.tenant_id || "",
      ""
    );
    if (!declaredTenant || declaredTenant !== cleanExpectedTenant) {
      const err = new Error(
        `TENANT_MISMATCH: La traza pertenece a ${declaredTenant || "NONE"}, no a ${cleanExpectedTenant}.`
      );
      err.code = "TENANT_MISMATCH";
      throw err;
    }

    const traceId = base.trace_id || base.id || base.evidence_id || "";
    const d1Hash = traceId && d1HashMap[traceId] ? d1HashMap[traceId] : "";
    const resolvedExpediente =
      base.expediente ||
      base.expedienteId ||
      parsedPayload.expediente ||
      parsedPayload.expedienteId ||
      this.expediente ||
      DEFAULT_EXPEDIENTE_REF;

    const inputText = base.input ?? base.prompt ?? parsedPayload.input ?? parsedPayload.prompt ?? "";
    const outputText =
      base.output ??
      base.responseOutput ??
      base.sanitized_payload ??
      parsedPayload.output ??
      parsedPayload.responseOutput ??
      "";

    let integrityHash =
      base.merkleRoot ||
      base.ms3v_hash ||
      base.ms3vHash ||
      parsedPayload.merkleRoot ||
      parsedPayload.ms3v_hash ||
      parsedPayload.verdict_data?.merkleRoot ||
      parsedPayload.verdict_data?.ms3vHash ||
      d1Hash ||
      "";

    if (!integrityHash) {
      integrityHash = await computeWebSha256(
        canonicalizeRfc8785({
          trace_id: traceId,
          evidence_id: base.evidence_id || base.id || "",
          tenant: cleanExpectedTenant,
          user: base.user || "anonymous",
          decision: base.decision || "ALLOW",
          verdict: base.verdict || "PERMITIDO",
          timestamp: base.timestamp || base.created_at || "",
          input: inputText,
          output: outputText,
          expediente: resolvedExpediente
        })
      );
    }

    const scopeEval = evaluateDeterministicScope(
      inputText,
      base.outOfScope === true || base.out_of_scope === true
    );
    const govState = resolveGovernanceState(base, base.decision || "ALLOW", integrityHash);

    return {
      ...base,
      expediente: resolvedExpediente,
      expedienteId: resolvedExpediente,
      id: base.id || base.evidence_id || traceId,
      evidence_id: base.evidence_id || base.id || traceId,
      trace_id: traceId,
      tenant: cleanExpectedTenant,
      tenant_id: cleanExpectedTenant,
      input: inputText,
      output: outputText,
      prompt: inputText,
      responseOutput: outputText,
      governed: govState.governed,
      governanceStatus: govState.governanceStatus,
      outOfScope: scopeEval.outOfScope,
      out_of_scope: scopeEval.outOfScope,
      scopeStatus: scopeEval.scopeStatus,
      scopeReason: scopeEval.scopeReason,
      deterministicScope: scopeEval,
      timestamp: base.timestamp || base.created_at || "",
      merkleRoot: integrityHash,
      ms3v_hash: integrityHash,
      ms3vHash: integrityHash,
      hash: integrityHash,
      integrityHash
    };
  }

  async getTenantTraces(tenantId, limit = 50) {
    const cleanTenant = resolveStrictTenant(tenantId);
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 500);
    const d1HashMap = {};

    if (this.env && this.env.DB) {
      try {
        await this.initializeSchema();

        try {
          const { results: traceHashes } = await this.env.DB.prepare(`
            SELECT trace_id, ms3v_hash FROM consolidated_traces WHERE tenant_id = ? ORDER BY rowid DESC LIMIT ?
          `)
            .bind(cleanTenant, safeLimit)
            .all();

          if (Array.isArray(traceHashes)) {
            for (const row of traceHashes) {
              if (row?.trace_id && row?.ms3v_hash) {
                d1HashMap[row.trace_id] = row.ms3v_hash;
              }
            }
          }
        } catch {}

        const { results } = await this.env.DB.prepare(`
          SELECT * FROM runs WHERE tenant = ? ORDER BY id DESC LIMIT ?
        `)
          .bind(cleanTenant, safeLimit)
          .all();

        if (results && results.length > 0) {
          const normalized = [];
          for (const item of results) {
            try {
              normalized.push(await this.normalizeTraceItem(item, cleanTenant, d1HashMap));
            } catch (mismatchErr) {
              console.warn("[Vault Engine] Traza descartada por tenant:", mismatchErr.message);
            }
          }
          return normalized;
        }
      } catch (err) {
        console.error("[Vault Engine] Error consultando trazas en D1:", err.message);
        if (!this.allowFallbackVault) throw err;
      }
    }

    const kv = this._getKv();
    if (kv && (this.allowFallbackVault || !this.env?.DB)) {
      try {
        const kvData = await kv.get(`runs_${cleanTenant}`, "json");
        if (Array.isArray(kvData)) {
          const matchingItems = kvData.filter((item) => {
            if (!item || typeof item !== "object") return false;
            const itemTenant = normalizeTenantId(
              item.tenant || item.tenant_id || "",
              ""
            );
            return itemTenant === cleanTenant;
          });

          const normalized = [];
          for (const item of matchingItems.slice(0, safeLimit)) {
            try {
              normalized.push(await this.normalizeTraceItem(item, cleanTenant, d1HashMap));
            } catch (mismatchErr) {
              console.warn("[Vault Engine] Traza KV descartada por tenant:", mismatchErr.message);
            }
          }
          return normalized;
        }
      } catch (err) {
        if (!this.allowFallbackVault) throw err;
      }
    }

    return [];
  }
}

EvidenceVaultEngine.schemaInitialized = false;

export default EvidenceVaultEngine;