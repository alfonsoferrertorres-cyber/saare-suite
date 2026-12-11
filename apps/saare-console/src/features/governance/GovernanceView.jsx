import React, { useState, useMemo, useCallback } from 'react';
import { GRC_MASTER_MATRIX, evaluateControlReadiness } from '../../config/grcMasterMatrix';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import {
  sanitizeTenantCode,
  saareFetch as defaultSaareFetch
} from '../../services/api/apiService';
import { API_ENDPOINTS } from '../../features/modules/registry';
import ParentalGovernanceTab from './ParentalGovernanceTab';

const INTERACTIVE_PROCESSES = {
  FORENSIC: {
    key: 'FORENSIC',
    processName: 'AuditorÃ­a Forense',
    _directive:
      'Ejecuta el protocolo S.A.A.R.E. en formato de AuditorÃ­a Forense sobre los logs del sistema. Incluye identificadores CRYPTO-ID y marcas de tiempo de los nodos.'
  },
  CORPORATE: {
    key: 'CORPORATE',
    processName: 'CertificaciÃ³n Corporativa',
    _directive:
      'Genera un informe oficial de S.A.A.R.E. con formato de CertificaciÃ³n Corporativa. Incluye matriz de KPIs de resiliencia y el resumen ejecutivo orientado a negocio.'
  },
  SECURITY: {
    key: 'SECURITY',
    processName: 'Blindaje Activo',
    _directive:
      'Activa el protocolo S.A.A.R.E. en Modo Seguridad. Despliega filtros perimetrales y de mitigaciÃ³n en tiempo real para contrarrestar vulnerabilidades lÃ³gicas.'
  },
  VERDICT: {
    key: 'VERDICT',
    processName: 'Veredicto de Integridad',
    _directive:
      'Ejecuta el Veredicto de Integridad del Protocolo S.A.A.R.E. sobre el siguiente flujo de datos. Clasifica cada componente como VALIDADO o RECHAZADO y proporciona la justificaciÃ³n forense de cada rechazo estructural.'
  },
  LEGAL: {
    key: 'LEGAL',
    processName: 'AuditorÃ­a JurÃ­dica',
    _directive:
      'Ejecuta la AuditorÃ­a JurÃ­dica del Protocolo S.A.A.R.E. sobre el contexto legal/procesal provisto. Contrasta las variables frente a marcos normativos vigentes.'
  },
  IP: {
    key: 'IP',
    processName: 'AuditorÃ­a de Propiedad Intelectual',
    _directive:
      'Ejecuta la AuditorÃ­a de Propiedad Intelectual (IP) del Protocolo S.A.A.R.E. sobre el activo/cÃ³digo [Identificador]. Compara las firmas lÃ³gicas contra bases de patentes y registros de marcas para emitir la tasa de similitud y blindaje industrial.'
  }
};

function normalizeTenantCode(raw) {
  return sanitizeTenantCode(raw || '');
}

function isPolicyEnabled(pol) {
  if (!pol || typeof pol !== 'object') return false;
  if (typeof pol.enabled === 'boolean') return pol.enabled;
  if (typeof pol.active === 'boolean') return pol.active;
  return Boolean(pol.enabled ?? pol.active);
}

function getControlFrameworks(control) {
  const mappings = control?.mappings || {};
  const list = [];
  if (Array.isArray(mappings.iso42001) && mappings.iso42001.length) list.push('ISO/IEC 42001');
  if (Array.isArray(mappings.aiAct) && mappings.aiAct.length) list.push('EU AI Act');
  if (Array.isArray(mappings.rgpd) && mappings.rgpd.length) list.push('RGPD / LOPDGDD');
  if (Array.isArray(mappings.ccnStic863) && mappings.ccnStic863.length) list.push('CCN-STIC 863');
  if (Array.isArray(mappings.iso27037) && mappings.iso27037.length) list.push('ISO/IEC 27037');
  if (Array.isArray(mappings.dora) && mappings.dora.length) list.push('DORA');
  return list;
}

function extractReportText(data) {
  if (!data || typeof data !== 'object') return '';
  const candidate =
    data.report ||
    data.analysis ||
    data.response ||
    data.output ||
    data.content ||
    data.message ||
    data.choices?.[0]?.message?.content ||
    data.choices?.[0]?.text ||
    '';

  if (typeof candidate === 'string' && candidate.trim()) {
    return candidate.trim();
  }
  if (Array.isArray(candidate)) {
    const text = candidate
      .map((item) => (typeof item === 'string' ? item : item?.text || item?.content || ''))
      .filter(Boolean)
      .join('\n');
    if (text.trim()) return text.trim();
  }
  return JSON.stringify(data, null, 2);
}

export default function GovernanceView({
  tenantId,
  userRole = 'TENANT_ADMIN',
  policies = [],
  activeRules = [],
  auditStats = {},
  saareFetch,
  onTogglePolicy,
  onOpenRuleModal,
  onDeleteCustomFilter,
  onOpenSubsidiesHub,
  onTriggerGovernance
}) {
  const [activeSubTab, setActiveSubTab] = useState('FRAMEWORKS');
  const [selectedFramework, setSelectedFramework] = useState('ALL');
  const [runningProcessKey, setRunningProcessKey] = useState('');
  const [reportModal, setReportModal] = useState(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const normalizedTenantId = useMemo(() => {
    const clean = normalizeTenantCode(tenantId);
    return clean || 'SIN_TENANT';
  }, [tenantId]);

  const frameworks = useMemo(() => {
    return Array.isArray(GRC_MASTER_MATRIX?.legalGovernance?.frameworks)
      ? GRC_MASTER_MATRIX.legalGovernance.frameworks
      : [];
  }, []);

  const safePolicies = useMemo(
    () => (Array.isArray(policies) ? policies.filter(Boolean) : []),
    [policies]
  );

  const safeRules = useMemo(
    () => (Array.isArray(activeRules) ? activeRules.filter(Boolean) : []),
    [activeRules]
  );

  const readinessContext = useMemo(() => {
    const hasActivePolicies = safePolicies.some(isPolicyEnabled);
    const hasActiveDlp = hasActivePolicies || safeRules.length > 0;
    const isFailClosed = Boolean(auditStats?.isFailClosed ?? true);
    const hasAuditHistory = Boolean(
      (auditStats?.totalInterceptions ?? auditStats?.totalTraces ?? 0) > 0
    );
    const hasMerkleSeal = Boolean(auditStats?.hasMerkleSeal);

    return {
      hasActivePolicies,
      hasActiveDlp,
      isFailClosed,
      hasAuditHistory,
      hasMerkleSeal,
    };
  }, [safePolicies, safeRules, auditStats]);

  const evaluatedControls = useMemo(() => {
    const rawControls = Array.isArray(GRC_MASTER_MATRIX?.controls)
      ? GRC_MASTER_MATRIX.controls
      : [];

    const mapped = rawControls.map((ctrl, idx) => {
      const id = ctrl.controlId || ctrl.id || `CTRL-${idx + 1}`;
      const readinessState = evaluateControlReadiness(ctrl, readinessContext);
      const isVerified = readinessState === 'VERIFICADO';
      const controlFrameworks = getControlFrameworks(ctrl);

      return {
        id,
        title: ctrl.domain || ctrl.title || ctrl.name || id,
        enforcementMode: ctrl.enforcementMode || 'EX_ANTE_POLICY',
        frameworks: controlFrameworks,
        readinessState,
        status: isVerified ? 'COMPLIANT' : 'PARTIAL',
        evidenceNote: Array.isArray(ctrl.requiredEvidence)
          ? ctrl.requiredEvidence.join(' Â· ')
          : '',
      };
    });

    if (selectedFramework === 'ALL') return mapped;
    return mapped.filter((item) => item.frameworks.includes(selectedFramework));
  }, [readinessContext, selectedFramework]);

  const readinessSummary = useMemo(() => {
    const allControls = Array.isArray(GRC_MASTER_MATRIX?.controls)
      ? GRC_MASTER_MATRIX.controls
      : [];
    const total = allControls.length || 1;
    const passed = allControls.filter(
      (c) => evaluateControlReadiness(c, readinessContext) === 'VERIFICADO'
    ).length;

    return {
      score: Math.round((passed / total) * 100),
      passedCount: passed,
      totalCount: total,
    };
  }, [readinessContext]);

  const handleRunProcess = useCallback(
    async (processKey) => {
      const proc = INTERACTIVE_PROCESSES[processKey];
      if (!proc || runningProcessKey) return;

      const cleanTenant = normalizeTenantCode(tenantId);
      if (!cleanTenant) {
        if (typeof onTriggerGovernance === 'function') {
          onTriggerGovernance('Indica un Tenant ID vÃ¡lido antes de ejecutar el proceso.');
        }
        return;
      }

      setRunningProcessKey(processKey);
      setCopiedReport(false);
      const t0 = performance.now();

      const promptPayload = [
        proc._directive,
        `Tenant: ${cleanTenant}. PolÃ­ticas activas: ${safePolicies.filter(isPolicyEnabled).length}/${safePolicies.length}. Reglas activas: ${safeRules.length}.`
      ].join('\n');

      try {
        const fetchFn = typeof saareFetch === 'function' ? saareFetch : defaultSaareFetch;
        const rawRes = await fetchFn('/api/v1/chat/completions', {
          method: 'POST',
          overrideTenant: cleanTenant,
          overrideRole: userRole,
          body: JSON.stringify({
            tenant_id: cleanTenant,
            prompt: promptPayload,
            messages: [{ role: 'user', content: promptPayload }],
            mode: 'GOVERNANCE_PROCESS_REPORT',
            process_name: proc.processName
          })
        });

        let data = {};
        if (rawRes && typeof rawRes.json === 'function') {
          data = await rawRes.json().catch(() => ({}));
          if (!rawRes.ok) {
            throw new Error(data?.message || data?.error || `HTTP ${rawRes.status}`);
          }
        } else if (rawRes && typeof rawRes === 'object') {
          data = rawRes;
        }

        const elapsedMs = `${(performance.now() - t0).toFixed(1)} ms`;
        setReportModal({
          processName: proc.processName,
          tenantId: cleanTenant,
          generatedAt: new Date().toLocaleString('es-ES'),
          latency: elapsedMs,
          content: extractReportText(data)
        });

        if (typeof onTriggerGovernance === 'function') {
          onTriggerGovernance(`Informe "${proc.processName}" generado en ${elapsedMs}.`);
        }
      } catch (err) {
        const msg = err?.message || 'Error al ejecutar el proceso.';
        if (typeof onTriggerGovernance === 'function') {
          onTriggerGovernance(`Error en "${proc.processName}": ${msg}`);
        }
      } finally {
        setRunningProcessKey('');
      }
    },
    [
      runningProcessKey,
      tenantId,
      safePolicies,
      safeRules.length,
      saareFetch,
      userRole,
      onTriggerGovernance
    ]
  );

  const handleCopyReport = useCallback(async () => {
    if (!reportModal?.content || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(reportModal.content);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2000);
    } catch {}
  }, [reportModal]);

  return (
    <section className="space-y-6" aria-label="Gobernanza y Cumplimiento Normativo">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white">
            Gobernanza Determinista &amp; Matriz GRC
          </h2>
          <p className="text-sm text-zinc-400">
            Tenant activo: <span className="font-mono text-zinc-200">{normalizedTenantId}</span> Â·
            Trust Anchor: <span className="font-mono text-zinc-300">{API_ENDPOINTS?.vaultAnchor || 'â€”'}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Subsecciones de gobernanza">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'FRAMEWORKS'}
            onClick={() => setActiveSubTab('FRAMEWORKS')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'FRAMEWORKS'
                ? 'bg-red-600 text-white'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            Marcos &amp; Controles
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'POLICIES'}
            onClick={() => setActiveSubTab('POLICIES')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'POLICIES'
                ? 'bg-red-600 text-white'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            PolÃ­ticas L7 ({safePolicies.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'PARENTAL'}
            onClick={() => setActiveSubTab('PARENTAL')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeSubTab === 'PARENTAL'
                ? 'bg-red-600 text-white'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            Control Parental / Menores
          </button>
          {typeof onOpenSubsidiesHub === 'function' && (
            <button
              type="button"
              onClick={onOpenSubsidiesHub}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
            >
              Subvenciones y Ayudas
            </button>
          )}
        </div>
      </div>

      {/* ACCIONES INTERACTIVAS ENMASCARADAS POR NOMBRE DE PROCESO */}
      <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Acciones de AuditorÃ­a y CertificaciÃ³n
            </h3>
            <p className="text-xs text-zinc-400">
              Ejecuta un proceso en un clic para obtener su informe en pantalla.
            </p>
          </div>
          {runningProcessKey && (
            <span className="text-xs font-semibold text-emerald-400">
              Procesando {INTERACTIVE_PROCESSES[runningProcessKey]?.processName}...
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {Object.values(INTERACTIVE_PROCESSES).map((proc) => (
            <button
              key={proc.key}
              type="button"
              disabled={Boolean(runningProcessKey)}
              onClick={() => handleRunProcess(proc.key)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:border-red-500/60 hover:bg-zinc-800 disabled:opacity-50 transition cursor-pointer"
            >
              {proc.processName}
            </button>
          ))}
        </div>
      </div>

      {activeSubTab === 'FRAMEWORKS' && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="text-xs uppercase tracking-wider text-zinc-400">
                Ãndice de PreparaciÃ³n GRC
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-bold text-white">
                  {readinessSummary.score}%
                </span>
                <StatusPill
                  status={readinessSummary.score >= 80 ? 'COMPLIANT' : 'PARTIAL'}
                />
              </div>
              <div className="mt-3">
                <ProgressBar value={readinessSummary.score} />
              </div>
              <p className="mt-2 text-[11px] text-zinc-400">
                {readinessSummary.passedCount} de {readinessSummary.totalCount} controles verificados
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="text-xs uppercase tracking-wider text-zinc-400">
                Reglas Deterministas Activas
              </div>
              <div className="mt-2 text-2xl font-bold text-white">{safeRules.length}</div>
              <p className="mt-1 text-xs text-zinc-400">
                EjecuciÃ³n determinista en memoria RAM previa al prompt
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="text-xs uppercase tracking-wider text-zinc-400">
                Marcos Normativos Mapeados
              </div>
              <div className="mt-2 text-2xl font-bold text-white">{frameworks.length}</div>
              <div className="mt-2">
                <label htmlFor="grc-framework-filter" className="sr-only">
                  Filtrar por marco normativo
                </label>
                <select
                  id="grc-framework-filter"
                  value={selectedFramework}
                  onChange={(e) => setSelectedFramework(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="ALL">Todos los marcos normativos</option>
                  {frameworks.map((fwName) => (
                    <option key={fwName} value={fwName}>
                      {fwName}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950/60">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-zinc-800 bg-zinc-900/80 text-xs uppercase text-zinc-400">
                <tr>
                  <th scope="col" className="px-4 py-3">Control</th>
                  <th scope="col" className="px-4 py-3">Marcos</th>
                  <th scope="col" className="px-4 py-3">Modo / Evidencia Requerida</th>
                  <th scope="col" className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {evaluatedControls.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-zinc-400">
                      No hay controles definidos para el filtro seleccionado.
                    </td>
                  </tr>
                ) : (
                  evaluatedControls.map((control, idx) => (
                    <tr key={`${control.id}-${idx}`} className="hover:bg-zinc-900/40">
                      <td className="px-4 py-3 font-medium text-zinc-100">
                        <div className="font-mono text-xs text-red-400">{control.id}</div>
                        <div>{control.title}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-300">
                        {control.frameworks.join(', ') || 'General'}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-400">
                        <div className="font-mono text-[11px] text-zinc-300">
                          {control.enforcementMode}
                        </div>
                        {control.evidenceNote && (
                          <div className="mt-0.5 text-[11px] text-zinc-400">
                            {control.evidenceNote}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={control.status} label={control.readinessState} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'POLICIES' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-zinc-400">
              Activa o desactiva polÃ­ticas de bloqueo, anonimizaciÃ³n PII y sellado forense.
            </p>
            {typeof onOpenRuleModal === 'function' && (
              <button
                type="button"
                onClick={onOpenRuleModal}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
              >
                + Nueva Regla Regex
              </button>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {safePolicies.length === 0 ? (
              <div className="col-span-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-sm text-zinc-400">
                No hay polÃ­ticas cargadas para este tenant.
              </div>
            ) : (
              safePolicies.map((pol, idx) => {
                const enabled = isPolicyEnabled(pol);
                const keyId = pol.id || `POL-${idx}`;
                return (
                  <div
                    key={keyId}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                  >
                    <div className="pr-4">
                      <div className="font-semibold text-zinc-100">{pol.name || keyId}</div>
                      <div className="mt-1 text-xs text-zinc-400">
                        {pol.description || pol.standard || pol.category || ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Alternar polÃ­tica ${pol.name || keyId}`}
                      onClick={() => typeof onTogglePolicy === 'function' && onTogglePolicy(pol.id)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        enabled
                          ? 'border border-emerald-500/40 bg-emerald-600/20 text-emerald-300'
                          : 'border border-zinc-700 bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {enabled ? 'ACTIVA' : 'INACTIVA'}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {safeRules.length > 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Reglas Regex Personalizadas ({safeRules.length})
              </h3>
              <ul className="mt-3 divide-y divide-zinc-800/80 text-xs">
                {safeRules.map((rule, idx) => {
                  const ruleId = rule.id || `RULE-${idx}`;
                  return (
                    <li key={ruleId} className="flex items-center justify-between gap-4 py-2">
                      <span className="font-semibold text-zinc-200">
                        {rule.name || ruleId}
                      </span>
                      <div className="flex items-center gap-2">
                        <code className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-zinc-300">
                          {rule.pattern || ''}
                        </code>
                        {typeof onDeleteCustomFilter === 'function' && rule.id && (
                          <button
                            type="button"
                            onClick={() => onDeleteCustomFilter(rule.id)}
                            className="rounded border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-red-500/50 hover:text-red-300 cursor-pointer"
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'PARENTAL' && (
        <ParentalGovernanceTab tenantId={normalizedTenantId} saareFetch={saareFetch} />
      )}

      {reportModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-2xl rounded-xl border border-zinc-700 bg-zinc-950 p-6 text-zinc-100 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">{reportModal.processName}</h3>
                <p className="text-xs text-zinc-400">
                  Tenant: <span className="font-mono text-zinc-200">{reportModal.tenantId}</span> Â·
                  Emitido: {reportModal.generatedAt} Â· Tiempo: {reportModal.latency}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportModal(null)}
                className="rounded px-2 py-1 text-sm font-bold text-zinc-400 hover:bg-zinc-800 hover:text-white cursor-pointer"
              >
                âœ•
              </button>
            </div>

            <pre className="my-4 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 p-4 font-mono text-xs text-zinc-200">
              {reportModal.content}
            </pre>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleCopyReport}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                {copiedReport ? 'Copiado' : 'Copiar informe'}
              </button>
              <button
                type="button"
                onClick={() => setReportModal(null)}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}