import React, { useState, useMemo, useCallback } from 'react';
import { GRC_MASTER_MATRIX, evaluateControlReadiness } from '../../config/grcMasterMatrix';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import {
  sanitizeTenantCode,
  saareFetch as defaultSaareFetch
} from '../../services/apiService';
import { API_ENDPOINTS } from '../../modules/registry';
import ParentalGovernanceTab from './ParentalGovernanceTab';

const INTERACTIVE_PROCESSES = {
  FORENSIC: {
    key: 'FORENSIC',
    processName: 'Auditoría Forense',
    _directive:
      'Ejecuta el protocolo S.A.A.R.E. en formato de Auditoría Forense sobre los logs del sistema. Incluye identificadores CRYPTO-ID y marcas de tiempo de los nodos.'
  },
  CORPORATE: {
    key: 'CORPORATE',
    processName: 'Certificación Corporativa',
    _directive:
      'Genera un informe oficial de S.A.A.R.E. con formato de Certificación Corporativa. Incluye matriz de KPIs de resiliencia y el resumen ejecutivo orientado a negocio.'
  },
  SECURITY: {
    key: 'SECURITY',
    processName: 'Blindaje Activo',
    _directive:
      'Activa el protocolo S.A.A.R.E. en Modo Seguridad. Despliega filtros perimetrales y de mitigación en tiempo real para contrarrestar vulnerabilidades lógicas.'
  },
  VERDICT: {
    key: 'VERDICT',
    processName: 'Veredicto de Integridad',
    _directive:
      'Ejecuta el Veredicto de Integridad del Protocolo S.A.A.R.E. sobre el siguiente flujo de datos. Clasifica cada componente como VALIDADO o RECHAZADO y proporciona la justificación forense de cada rechazo estructural.'
  },
  LEGAL: {
    key: 'LEGAL',
    processName: 'Auditoría Jurídica',
    _directive:
      'Ejecuta la Auditoría Jurídica del Protocolo S.A.A.R.E. sobre el contexto legal/procesal provisto. Contrasta las variables frente a marcos normativos vigentes.'
  },
  IP: {
    key: 'IP',
    processName: 'Auditoría de Propiedad Intelectual',
    _directive:
      'Ejecuta la Auditoría de Propiedad Intelectual (IP) del Protocolo S.A.A.R.E. sobre el activo/código [Identificador]. Compara las firmas lógicas contra bases de patentes y registros de marcas para emitir la tasa de similitud y blindaje industrial.'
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

  const handleRunProcess = useCallback(
    async (processKey) => {
      const proc = INTERACTIVE_PROCESSES[processKey];
      if (!proc || runningProcessKey) return;

      const cleanTenant = normalizeTenantCode(tenantId);
      if (!cleanTenant) {
        if (typeof onTriggerGovernance === 'function') {
          onTriggerGovernance('Indica un Tenant ID válido antes de ejecutar el proceso.');
        }
        return;
      }

      setRunningProcessKey(processKey);
      setCopiedReport(false);
      const t0 = performance.now();

      const promptPayload = [
        proc._directive,
        `Tenant: ${cleanTenant}. Políticas activas: ${safePolicies.filter(isPolicyEnabled).length}/${safePolicies.length}. Reglas activas: ${safeRules.length}.`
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
            Tenant activo: <span className="font-mono text-zinc-200">{normalizedTenantId}</span> ·
            Trust Anchor: <span className="font-mono text-zinc-300">{API_ENDPOINTS?.vaultAnchor || '—'}</span>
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
            Políticas L7 ({safePolicies.length})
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
              Acciones de Auditoría y Certificación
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
              <div className="mt-2 text-2xl font-bold text-white">{safeRules.length}</div>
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