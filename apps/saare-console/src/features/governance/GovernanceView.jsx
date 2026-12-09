import React, { useState, useMemo } from 'react';
import { GRC_MASTER_MATRIX, evaluateControlReadiness } from '../../config/grcMasterMatrix';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import { sanitizeTenantCode } from '../../services/apiService';
import { API_ENDPOINTS } from '../../modules/registry';
import ParentalGovernanceTab from './ParentalGovernanceTab';

function normalizeTenantCode(raw) {
  return sanitizeTenantCode(raw || '');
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
  const [selectedFramework, setSelectedFramework] = useState('ALL');

  const normalizedTenantId = useMemo(() => {
    const clean = normalizeTenantCode(tenantId);
    return clean || 'SIN_TENANT';
  }, [tenantId]);

  const frameworks = useMemo(() => {
    return Array.isArray(GRC_MASTER_MATRIX?.legalGovernance?.frameworks)
      ? GRC_MASTER_MATRIX.legalGovernance.frameworks
      : [];
  }, []);

  const readinessContext = useMemo(() => {
    const hasActivePolicies =
      Array.isArray(policies) && policies.some((p) => Boolean(p?.enabled));
    const hasActiveDlp =
      hasActivePolicies || (Array.isArray(activeRules) && activeRules.length > 0);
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
  }, [policies, activeRules, auditStats]);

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
          ? ctrl.requiredEvidence.join(' · ')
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

  return (
    <section className="space-y-6" aria-label="Gobernanza y Cumplimiento Normativo">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-white">
            Gobernanza Determinista &amp; Matriz GRC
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
            Marcos &amp; Controles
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
                  <th className="px-4 py-3">Control</th>
                  <th className="px-4 py-3">Marcos</th>
                  <th className="px-4 py-3">Modo / Evidencia Requerida</th>
                  <th className="px-4 py-3">Estado</th>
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
                  evaluatedControls.map((control) => (
                    <tr key={control.id} className="hover:bg-zinc-900/40">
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