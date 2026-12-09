import React, { useState, useMemo } from 'react';
import { GRC_MASTER_MATRIX, evaluateControlReadiness } from '../../config/grcMasterMatrix';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import { sanitizeTenantCode } from '../../services/apiService';
import { API_ENDPOINTS } from '../../modules/registry';
import ParentalGovernanceTab from './ParentalGovernanceTab';

function normalizeTenantCode(raw) {
  return sanitizeTenantCode(raw || '');
}

export default function GovernanceView({
  tenantId,
  policies = [],
  activeRules = [],
  auditStats = {},
  saareFetch,
  onTogglePolicy,
  onOpenRuleModal,
}) {
  const [activeSubTab, setActiveSubTab] = useState('FRAMEWORKS');
  const [selectedFrameworkId, setSelectedFrameworkId] = useState('ALL');

  const normalizedTenantId = useMemo(() => {
    const clean = normalizeTenantCode(tenantId);
    return clean || 'SIN_TENANT';
  }, [tenantId]);

  const frameworks = useMemo(() => {
    return Array.isArray(GRC_MASTER_MATRIX?.legalGovernance?.frameworks)
      ? GRC_MASTER_MATRIX.legalGovernance.frameworks
      : [];
  }, []);

  const controls = useMemo(() => {
    const rawControls = Array.isArray(GRC_MASTER_MATRIX?.controls)
      ? GRC_MASTER_MATRIX.controls
      : [];
    if (selectedFrameworkId === 'ALL') return rawControls;
    return rawControls.filter(
      (ctrl) =>
        ctrl.frameworkId === selectedFrameworkId ||
        (Array.isArray(ctrl.frameworks) && ctrl.frameworks.includes(selectedFrameworkId))
    );
  }, [selectedFrameworkId]);

  const readinessSummary = useMemo(() => {
    if (typeof evaluateControlReadiness === 'function') {
      return evaluateControlReadiness({
        policies,
        activeRules,
        auditStats,
      });
    }
    const total = controls.length || 1;
    const passed = controls.filter((c) => c.status === 'COMPLIANT').length;
    return {
      score: Math.round((passed / total) * 100),
      passedCount: passed,
      totalCount: total,
    };
  }, [controls, policies, activeRules, auditStats]);

  return (
    <section className="space-y-6" aria-label="Gobernanza y Cumplimiento Normativo">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white">
            Gobernanza Determinista & Matriz GRC
          </h2>
          <p className="text-sm text-zinc-400">
            Tenant activo: <span className="font-mono text-zinc-200">{normalizedTenantId}</span> ·
            Trust Anchor: <span className="font-mono text-zinc-300">{API_ENDPOINTS.vaultAnchor}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Subsecciones de gobernanza">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'FRAMEWORKS'}
            onClick={() => setActiveSubTab('FRAMEWORKS')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeSubTab === 'FRAMEWORKS'
                ? 'bg-red-600 text-white'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            Marcos & Controles
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'POLICIES'}
            onClick={() => setActiveSubTab('POLICIES')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeSubTab === 'POLICIES'
                ? 'bg-red-600 text-white'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            Políticas L7 ({policies.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'PARENTAL'}
            onClick={() => setActiveSubTab('PARENTAL')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeSubTab === 'PARENTAL'
                ? 'bg-red-600 text-white'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800'
            }`}
          >
            Control Parental / Menores
          </button>
        </div>
      </div>

      {activeSubTab === 'FRAMEWORKS' && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="text-xs uppercase tracking-wider text-zinc-400">
                Índice de Preparación GRC
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="text-2xl font-bold text-white">
                  {readinessSummary?.score ?? 0}%
                </span>
                <StatusPill
                  status={(readinessSummary?.score ?? 0) >= 80 ? 'COMPLIANT' : 'PARTIAL'}
                />
              </div>
              <div className="mt-3">
                <ProgressBar value={readinessSummary?.score ?? 0} />
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="text-xs uppercase tracking-wider text-zinc-400">
                Reglas Deterministas Activas
              </div>
              <div className="mt-2 text-2xl font-bold text-white">{activeRules.length}</div>
              <p className="mt-1 text-xs text-zinc-400">
                Ejecución determinista en memoria RAM previa al prompt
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
                  value={selectedFrameworkId}
                  onChange={(e) => setSelectedFrameworkId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="ALL">Todos los marcos normativos</option>
                  {frameworks.map((fw) => (
                    <option key={fw.id} value={fw.id}>
                      {fw.name || fw.id}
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
                  <th className="px-4 py-3">Control</th>
                  <th className="px-4 py-3">Marco</th>
                  <th className="px-4 py-3">Mecanismo Técnico SAARE</th>
                  <th className="px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {controls.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-zinc-400">
                      No hay controles definidos para el filtro seleccionado.
                    </td>
                  </tr>
                ) : (
                  controls.map((control) => (
                    <tr key={control.id} className="hover:bg-zinc-900/40">
                      <td className="px-4 py-3 font-medium text-zinc-100">
                        <div className="font-mono text-xs text-red-400">{control.id}</div>
                        <div>{control.title || control.name}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-300">
                        {control.frameworkId || (control.frameworks || []).join(', ')}
                      </td>
                      <td className="px-4 py-3 text-xs text-zinc-400">
                        {control.technicalMapping || control.description || 'Interceptación L7'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={control.status || 'COMPLIANT'} />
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
          <div className="flex items-center justify-between">
            <p className="text-sm text-zinc-400">
              Activa o desactiva políticas de bloqueo, anonimización PII y sellado forense.
            </p>
            {typeof onOpenRuleModal === 'function' && (
              <button
                type="button"
                onClick={onOpenRuleModal}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500"
              >
                + Nueva Regla Regex
              </button>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {policies.length === 0 ? (
              <div className="col-span-2 rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-sm text-zinc-400">
                No hay políticas cargadas para este tenant.
              </div>
            ) : (
              policies.map((pol) => (
                <div
                  key={pol.id}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                >
                  <div className="pr-4">
                    <div className="font-semibold text-zinc-100">{pol.name || pol.id}</div>
                    <div className="mt-1 text-xs text-zinc-400">{pol.description}</div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Alternar política ${pol.name || pol.id}`}
                    onClick={() => onTogglePolicy && onTogglePolicy(pol.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      pol.enabled
                        ? 'border border-emerald-500/40 bg-emerald-600/20 text-emerald-300'
                        : 'border border-zinc-700 bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {pol.enabled ? 'ACTIVA' : 'INACTIVA'}
                  </button>
                </div>
              ))
            )}
          </div>

          {Array.isArray(activeRules) && activeRules.length > 0 && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Reglas Regex Personalizadas ({activeRules.length})
              </h3>
              <ul className="mt-3 divide-y divide-zinc-800/80 text-xs">
                {activeRules.map((rule) => (
                  <li key={rule.id} className="flex items-center justify-between gap-4 py-2">
                    <span className="font-semibold text-zinc-200">{rule.name}</span>
                    <code className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-zinc-300">
                      {rule.pattern}
                    </code>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'PARENTAL' && (
        <ParentalGovernanceTab tenantId={normalizedTenantId} saareFetch={saareFetch} />
      )}
    </section>
  );
}