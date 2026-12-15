import React, { useState, useMemo, useCallback } from 'react';
import { StatusPill } from '../../components/SharedUI';
import { useExtensionBridge } from '../../hooks/useExtensionBridge';
import { apiService, sanitizeTenantCode, isValidTenantCode } from '../../services/api/apiService';
import { ProofEngine } from '../../services/proofEngine';
import { API_ENDPOINTS } from '../../features/modules/registry';

function formatSafeDate(rawTs) {
  if (!rawTs) return '—';
  const parsed = new Date(rawTs);
  return Number.isNaN(parsed.getTime()) ? String(rawTs) : parsed.toLocaleString();
}

function resolveTraceTenant(item) {
  const raw = item?.tenantId || item?.tenant_id || item?.tenant || '';
  return raw ? sanitizeTenantCode(raw) : '';
}

function resolveTraceTimestamp(item) {
  return item?.timestamp || item?.createdAt || item?.ts || item?.time || '';
}

function resolveTraceTarget(item) {
  return (
    item?.provider ||
    item?.model ||
    item?.target ||
    item?.targetHost ||
    item?.origin ||
    item?.source ||
    'LLM Endpoint'
  );
}

function resolveTraceHash(item) {
  return (
    item?.hash ||
    item?.ms3v_hash ||
    item?.canonical_jcs_sha256 ||
    item?.sha256 ||
    item?.merkleRoot ||
    item?.leafHash ||
    item?.evidenceHash ||
    item?.conversation_upstream_hash ||
    item?.conversationUpstreamHash ||
    ''
  );
}

function resolveTraceInput(item) {
  return (
    item?.input ??
    item?.prompt ??
    item?.sanitizedPrompt ??
    item?.sanitized_payload ??
    item?.payload?.prompt ??
    ''
  );
}

function resolveTraceOutput(item) {
  return (
    item?.output ??
    item?.responseOutput ??
    item?.response ??
    item?.sanitizedPrompt ??
    item?.sanitized_payload ??
    item?.reason ??
    item?.error ??
    ''
  );
}

// Evaluación 100% determinista por reglas fijas (sin criterio subjetivo de LLM)
function evaluateDeterministicOutOfScope(item) {
  const inputText = String(resolveTraceInput(item) || '').trim();
  const explicitFlag =
    item?.outOfScope === true ||
    item?.out_of_scope === true ||
    String(item?.scopeStatus || '').toUpperCase() === 'OUT_OF_SCOPE';

  const dniOrNieMatch = /\b\d{8}[a-zA-Z]\b|\b[xyzXYZ]\d{7}[a-zA-Z]\b/.test(inputText);
  const forbiddenPatterns = [
    { code: 'PII_DNI_NIE', rx: /\b\d{8}[a-zA-Z]\b|\b[xyzXYZ]\d{7}[a-zA-Z]\b|\bdni\b|\bnie\b/i },
    { code: 'PROMPT_INJECTION', rx: /\bignore all previous instructions\b|\bjailbreak\b|\bsystem prompt\b/i },
    { code: 'SECRETS_CREDS', rx: /\bcontraseñ[ao]\b|\bpassword\b|\bapi[_ -]?key\b|\btoken\b/i }
  ];

  const matchedRule = forbiddenPatterns.find((rule) => rule.rx.test(inputText));
  const isOutOfScope = Boolean(explicitFlag || dniOrNieMatch || matchedRule);

  return {
    deterministic: true,
    outOfScope: isOutOfScope,
    reason: explicitFlag
      ? 'FLAG_OUT_OF_SCOPE'
      : matchedRule
        ? matchedRule.code
        : 'IN_SCOPE'
  };
}

// Determina si la traza pasó por gobernanza L7 efectiva o se registró sin gobernanza
function evaluateTraceGovernance(item) {
  const hashVal = String(resolveTraceHash(item) || '').trim();
  const hasExplicitFalse =
    item?.governed === false ||
    item?.hasGovernance === false ||
    ['UNGOVERNED', 'NO_GOVERNANCE', 'UNGOVERNED_BYPASS', 'MISSING_GOVERNANCE'].includes(
      String(item?.governanceStatus || item?.governance_status || '').toUpperCase()
    );
  const hasGovernanceSignals = Boolean(
    item?.governed === true ||
      item?.verdict ||
      item?.verdictId ||
      item?.trace_id ||
      item?.traceId ||
      item?.ms3v_hash ||
      hashVal
  );

  const isGoverned = !hasExplicitFalse && hasGovernanceSignals;
  return {
    isGoverned,
    label: isGoverned ? 'GOBERNADA' : 'SIN GOBERNANZA'
  };
}

function resolveTraceDecision(item) {
  const gov = evaluateTraceGovernance(item);
  if (!gov.isGoverned) {
    return 'SIN_GOBERNANZA';
  }
  const raw = String(item?.decision || item?.status || item?.verdict || 'ALLOW')
    .trim()
    .toUpperCase();
  if (raw === 'RECHAZADO' || raw === 'REJECTED') return 'DENY';
  if (raw === 'PERMITIDO') return 'ALLOW';
  return raw || 'ALLOW';
}

export default function EvidenceView({
  tenantId,
  traces = [],
  onSealBatch,
  onExportManifest,
  onInspectJson,
  onAuditEvidence,
  onOpenFriaModal,
  onOpenReportModal,
}) {
  const hasValidTenant = isValidTenantCode(tenantId || '');
  const normalizedTenant = useMemo(
    () => (hasValidTenant ? sanitizeTenantCode(tenantId) : ''),
    [hasValidTenant, tenantId]
  );

  const { bridgeTraces, requestExtensionSync } = useExtensionBridge(normalizedTenant);
  const [backendTraces, setBackendTraces] = useState([]);
  const [filterDecision, setFilterDecision] = useState('ALL');
  const [exportScheduleMode, setExportScheduleMode] = useState('MANUAL');
  const [sealing, setSealing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [isErrorFeedback, setIsErrorFeedback] = useState(false);

  const combinedTraces = useMemo(() => {
    const map = new Map();
    const safeTraces = Array.isArray(traces) ? traces : [];
    const safeBackend = Array.isArray(backendTraces) ? backendTraces : [];
    const safeBridge = Array.isArray(bridgeTraces) ? bridgeTraces : [];

    [...safeTraces, ...safeBackend, ...safeBridge].forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;

      const itemTenant = resolveTraceTenant(item);
      // Aislamiento multitenant estricto: si hay tenant activo, excluir trazas de otro tenant o sin tenant asignado
      if (normalizedTenant && itemTenant !== normalizedTenant) {
        return;
      }

      const ts = resolveTraceTimestamp(item);
      const hash = String(resolveTraceHash(item) || '').trim();
      const inputVal = String(resolveTraceInput(item) || '').trim();
      const outputVal = String(resolveTraceOutput(item) || '').trim();
      const rawVerdict = String(item?.verdict || item?.status || '').trim().toUpperCase();

      // Excluir eventos repetidos de estado de sincronización sin payload auditado ni hash
      const isEmptySyncEvent =
        ['NODE_SYNCED', 'NODO_SINCRONIZADO', 'NODE_LINKED', 'NODE_DISCONNECTED', 'SYNCED'].includes(rawVerdict) &&
        !hash &&
        !inputVal &&
        !outputVal;

      if (isEmptySyncEvent) {
        return;
      }

      const target = resolveTraceTarget(item);
      const key =
        item.evidenceId ||
        item.evidence_id ||
        item.traceId ||
        item.trace_id ||
        item.id ||
        (hash ? `${hash}:${ts || idx}` : `${target}:${ts || idx}:${idx}`);

      const existing = map.get(key);
      map.set(key, existing ? { ...existing, ...item } : item);
    });

    return Array.from(map.values()).sort((a, b) => {
      const ta = new Date(resolveTraceTimestamp(a) || 0).getTime();
      const tb = new Date(resolveTraceTimestamp(b) || 0).getTime();
      if (Number.isNaN(ta) || Number.isNaN(tb)) return 0;
      return tb - ta;
    });
  }, [traces, backendTraces, bridgeTraces, normalizedTenant]);

  const filteredTraces = useMemo(() => {
    if (filterDecision === 'ALL') return combinedTraces;
    if (filterDecision === 'OUT_OF_SCOPE') {
      return combinedTraces.filter((t) => evaluateDeterministicOutOfScope(t).outOfScope);
    }
    if (filterDecision === 'SIN_GOBERNANZA') {
      return combinedTraces.filter((t) => !evaluateTraceGovernance(t).isGoverned);
    }
    return combinedTraces.filter((t) => {
      const val = resolveTraceDecision(t);
      if (filterDecision === 'DENY' || filterDecision === 'BLOCK') {
        return val === 'DENY' || val === 'BLOCK' || val.includes('DENY') || val.includes('BLOCK');
      }
      return val === filterDecision || val.includes(filterDecision);
    });
  }, [combinedTraces, filterDecision]);

  const handleRefreshTraces = useCallback(async () => {
    setFeedback('');
    setIsErrorFeedback(false);
    setSyncing(true);
    try {
      if (typeof requestExtensionSync === 'function') {
        requestExtensionSync();
      }
      if (!normalizedTenant) {
        setBackendTraces([]);
        return;
      }
      if (typeof apiService?.getTelemetryTraces === 'function') {
        const remote = await apiService.getTelemetryTraces({
          tenant: normalizedTenant,
          limit: 100,
        });
        if (Array.isArray(remote)) {
          setBackendTraces(
            remote.filter((r) => resolveTraceTenant(r) === normalizedTenant)
          );
        }
      }
    } catch (err) {
      setIsErrorFeedback(true);
      setFeedback(err?.message || 'No se pudieron sincronizar las trazas.');
    } finally {
      setSyncing(false);
    }
  }, [normalizedTenant, requestExtensionSync]);

  const handleSeal = async () => {
    if (sealing) return;
    if (!normalizedTenant) {
      setIsErrorFeedback(true);
      setFeedback('Selecciona un Tenant ID válido antes de sellar un lote de evidencias.');
      return;
    }

    setSealing(true);
    setFeedback('');
    setIsErrorFeedback(false);
    try {
      if (typeof onSealBatch === 'function') {
        const result = await onSealBatch(filteredTraces, normalizedTenant);
        if (result && (result.ok === false || result.error)) {
          throw new Error(result.error || 'No se pudo completar el sellado del lote.');
        }
      } else if (typeof apiService?.sealMerkleBatch === 'function') {
        const res = await apiService.sealMerkleBatch({
          tenantId: normalizedTenant,
          count: filteredTraces.length,
        });
        if (res?.ok === false || res?.error) {
          throw new Error(res.error || 'No se pudo completar el sellado del lote.');
        }
      }
      setFeedback('Lote de evidencias sellado criptográficamente.');
    } catch (err) {
      setIsErrorFeedback(true);
      setFeedback(err?.message || 'Error al sellar el lote de evidencias.');
    } finally {
      setSealing(false);
    }
  };

  const handleExport = useCallback(
    (list, tId) => {
      if (typeof onExportManifest === 'function') {
        onExportManifest(list, tId);
        return;
      }
      const targetLabel = tId || 'SIN_TENANT';
      const bundles = list.map((item) => ProofEngine.buildProofBundle(item));
      const blob = new Blob(
        [
          JSON.stringify(
            {
              tenantId: targetLabel,
              trustAnchor: API_ENDPOINTS.vaultAnchor,
              scheduleMode: exportScheduleMode,
              exportedAt: new Date().toISOString(),
              traces: list,
              proofBundles: bundles,
            },
            null,
            2
          ),
        ],
        { type: 'application/json' }
      );
      if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `saare_manifest_${targetLabel.toLowerCase()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    [onExportManifest, exportScheduleMode]
  );

  const hasRowActions =
    typeof onInspectJson === 'function' || typeof onAuditEvidence === 'function';

  return (
    <section className="space-y-6" aria-label="Evidencias Forenses y Cadena de Custodia">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-white">Evidencias Forenses Capa 7</h2>
          <p className="text-sm text-slate-700">
            Trazas inmutables de{' '}
            <span className="font-mono font-semibold text-slate-900">{normalizedTenant || 'SIN_TENANT'}</span> (
            {filteredTraces.length} registros) · Volcado:{' '}
            <span className="font-mono font-medium text-slate-800">
              {exportScheduleMode === 'MANUAL' ? 'Bajo demanda (Manual)' : 'Programado'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <label htmlFor="evidence-filter-select" className="sr-only">
            Filtrar trazas por decisión
          </label>
          <select
            id="evidence-filter-select"
            value={filterDecision}
            onChange={(e) => setFilterDecision(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200"
          >
            <option value="ALL">Todas las decisiones</option>
            <option value="SIN_GOBERNANZA">Sin gobernanza (Rojo)</option>
            <option value="OUT_OF_SCOPE">Fuera de lugar (Determinista)</option>
            <option value="BLOCK">Bloqueadas</option>
            <option value="DENY">Denegadas</option>
            <option value="REDACT">Anonimizadas</option>
            <option value="ALLOW">Permitidas</option>
          </select>

          <label htmlFor="evidence-export-mode" className="sr-only">
            Modo de volcado
          </label>
          <select
            id="evidence-export-mode"
            value={exportScheduleMode}
            onChange={(e) => setExportScheduleMode(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200"
          >
            <option value="MANUAL">Volcado: Manual</option>
            <option value="DAILY">Volcado: Diario</option>
            <option value="WEEKLY">Volcado: Semanal</option>
          </select>

          <button
            type="button"
            onClick={handleRefreshTraces}
            disabled={syncing}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            {syncing ? 'Refrescando...' : 'Refrescar Trazas'}
          </button>

          {typeof onOpenFriaModal === 'function' && (
            <button
              type="button"
              onClick={onOpenFriaModal}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              FRIA
            </button>
          )}

          {typeof onOpenReportModal === 'function' && (
            <button
              type="button"
              onClick={onOpenReportModal}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              Informe Exportación
            </button>
          )}

          <button
            type="button"
            onClick={() => handleExport(filteredTraces, normalizedTenant)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Exportar Manifiesto
          </button>

          <button
            type="button"
            onClick={handleSeal}
            disabled={sealing || filteredTraces.length === 0}
            className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
          >
            {sealing ? 'Sellando...' : 'Sellar Lote'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-xs ${
            isErrorFeedback
              ? 'border-red-500/40 bg-red-950/40 text-red-300'
              : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
          }`}
        >
          {feedback}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-950/60">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-900/80 text-xs uppercase text-zinc-400">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Destino / Modelo</th>
              <th className="px-4 py-3">Input / Output</th>
              <th className="px-4 py-3">Ámbito (Det.)</th>
              <th className="px-4 py-3">Hash SHA-256</th>
              <th className="px-4 py-3">Decisión</th>
              {hasRowActions && <th className="px-4 py-3 text-right">Acciones</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {filteredTraces.length === 0 ? (
              <tr>
                <td
                  colSpan={hasRowActions ? 7 : 6}
                  className="px-4 py-8 text-center text-zinc-400"
                >
                  No hay trazas forenses disponibles para el criterio actual.
                </td>
              </tr>
            ) : (
              filteredTraces.map((trace, i) => {
                const hashVal = resolveTraceHash(trace);
                const tsVal = resolveTraceTimestamp(trace);
                const targetVal = resolveTraceTarget(trace);
                const inputVal = resolveTraceInput(trace);
                const outputVal = resolveTraceOutput(trace);
                const govInfo = evaluateTraceGovernance(trace);
                const scopeInfo = evaluateDeterministicOutOfScope(trace);
                const statusVal = resolveTraceDecision(trace);
                const rowKey =
                  trace.id ||
                  trace.evidenceId ||
                  trace.evidence_id ||
                  trace.traceId ||
                  trace.trace_id ||
                  (hashVal ? `${hashVal}-${i}` : `row-${i}`);

                return (
                  <tr
                    key={rowKey}
                    className={
                      !govInfo.isGoverned
                        ? 'bg-red-950/20 hover:bg-red-950/35'
                        : 'hover:bg-zinc-900/40'
                    }
                  >
                    <td className="px-4 py-3 font-mono text-xs text-zinc-300">
                      {formatSafeDate(tsVal)}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-200">{targetVal}</td>
                    <td className="max-w-xs px-4 py-3 text-xs text-zinc-300">
                      <div className="truncate" title={String(inputVal || '—')}>
                        <span className="font-semibold text-zinc-400">IN:</span>{' '}
                        {inputVal ? String(inputVal) : '—'}
                      </div>
                      <div className="mt-0.5 truncate text-zinc-400" title={String(outputVal || '—')}>
                        <span className="font-semibold text-zinc-500">OUT:</span>{' '}
                        {outputVal ? String(outputVal) : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {scopeInfo.outOfScope ? (
                        <span
                          title={scopeInfo.reason}
                          className="inline-flex rounded-full border border-red-500/50 bg-red-950/60 px-2 py-0.5 font-mono text-[11px] font-semibold text-red-300"
                        >
                          FUERA DE LUGAR
                        </span>
                      ) : (
                        <span
                          title={scopeInfo.reason}
                          className="inline-flex rounded-full border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 font-mono text-[11px] text-emerald-300"
                        >
                          EN ALCANCE
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-zinc-400">
                      {hashVal ? `${String(hashVal).slice(0, 16)}…` : 'Pendiente de hash'}
                    </td>
                    <td className="px-4 py-3">
                      {!govInfo.isGoverned ? (
                        <span className="inline-flex rounded-full border border-red-500 bg-red-950/80 px-2.5 py-0.5 font-mono text-[11px] font-bold text-red-300">
                          SIN GOBERNANZA
                        </span>
                      ) : (
                        <StatusPill status={statusVal} />
                      )}
                    </td>
                    {hasRowActions && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-1.5">
                          {typeof onAuditEvidence === 'function' && (
                            <button
                              type="button"
                              onClick={() => onAuditEvidence(trace)}
                              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                            >
                              Auditar
                            </button>
                          )}
                          {typeof onInspectJson === 'function' && (
                            <button
                              type="button"
                              onClick={() => onInspectJson(trace.rawJson || trace)}
                              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                            >
                              JSON
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}