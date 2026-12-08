import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  FileText,
  RefreshCw,
  Download,
  Key,
  Database,
  Award,
  Layers,
  FileCheck,
  UserCheck,
  Cpu,
  SlidersHorizontal,
  LogOut,
  Server,
  Cloud,
  Globe,
  Eye,
  ShieldAlert
} from 'lucide-react';
import { apiService, saareFetch } from '../services/apiService';

const isDeniedTrace = (t) =>
  Boolean(
    t &&
      (t.final_decision === 'DENY' ||
        t.decision === 'DENY' ||
        t.verdict === 'DENY' ||
        t.verdict === 'RECHAZADO' ||
        t.verdict === 'REJECTED')
  );

const isPiiOrJailbreakTrace = (t) => {
  if (!t) return false;
  if (t.verdict === 'SANCP_SANITIZED') return true;
  const descriptor = `${t.cat || ''} ${t.category || ''} ${t.type || ''} ${t.reason || ''} ${t.prompt || ''}`.toUpperCase();
  return (
    descriptor.includes('PII') ||
    descriptor.includes('JAILBREAK') ||
    descriptor.includes('INJECTION') ||
    descriptor.includes('SECRET') ||
    descriptor.includes('DLP')
  );
};

export default function DashboardMain({
  userSession = {},
  onLogout,
  onOpenSeats,
  onOpenOfficialReports,
  onOpenSubsidies
}) {
  const activeTenant = String(userSession?.tenantName || userSession?.tenantId || '').trim();
  const operatorEmail = String(userSession?.email || '').trim();

  const [activeWorkspaceTab, setActiveWorkspaceTab] = useState('EVIDENCIAS');
  const [activeRole, setActiveRole] = useState(userSession?.role || 'READ_ONLY');
  const [categoryFilter, setCategoryFilter] = useState('TODOS');
  const [statusNotice, setStatusNotice] = useState('');

  const [showDeploymentModal, setShowDeploymentModal] = useState(false);
  const [actionModal, setActionModal] = useState({
    type: null,
    title: '',
    loading: false,
    result: null,
    error: ''
  });
  const [inspectedTrace, setInspectedTrace] = useState(null);

  const [traces, setTraces] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (userSession?.role) {
      setActiveRole(userSession.role);
    }
  }, [userSession?.role]);

  const getBaseUrl = useCallback(() => {
    if (typeof window !== 'undefined') {
      const override = localStorage.getItem('saare_override_vault_host');
      if (override && override.trim() !== '') return override.trim().replace(/\/+$/, '');
    }
    const envUrl =
      typeof import.meta !== 'undefined' && import.meta.env
        ? import.meta.env.VITE_CONTROL_PLANE_URL ||
          import.meta.env.VITE_API_URL ||
          import.meta.env.VITE_API_BASE_URL
        : null;

    if (envUrl && typeof envUrl === 'string') {
      return envUrl
        .trim()
        .replace(/\/+$/, '')
        .replace(/\/api\/v1$/i, '')
        .replace(/\/api$/i, '')
        .replace(/\/v1$/i, '');
    }

    return 'https://api.saare.es';
  }, []);

  const fetchTraces = useCallback(async () => {
    if (!activeTenant) {
      setTraces([]);
      return;
    }

    setLoading(true);
    setStatusNotice('');
    const baseUrl = getBaseUrl();

    try {
      const res = await fetch(
        `${baseUrl}/api/v1/traces?tenant=${encodeURIComponent(activeTenant)}`,
        {
          headers: {
            'Content-Type': 'application/json',
            'x-saare-tenant': activeTenant
          }
        }
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      let incomingTraces = [];

      if (Array.isArray(data?.traces)) incomingTraces = data.traces;
      else if (Array.isArray(data?.evidences)) incomingTraces = data.evidences;
      else if (Array.isArray(data)) incomingTraces = data;

      incomingTraces.sort((a, b) => {
        const timeA = new Date(a.timestamp || a.created_at || a.created || 0).getTime();
        const timeB = new Date(b.timestamp || b.created_at || b.created || 0).getTime();
        return timeB - timeA;
      });

      setTraces(incomingTraces);
    } catch (err) {
      setStatusNotice(err?.message || 'No se pudieron obtener las trazas del tenant.');
    } finally {
      setLoading(false);
    }
  }, [activeTenant, getBaseUrl]);

  useEffect(() => {
    fetchTraces();

    if (!activeTenant || typeof EventSource === 'undefined') {
      return undefined;
    }

    const baseUrl = getBaseUrl();
    const sseUrl = `${baseUrl}/api/v1/telemetry/stream?tenant=${encodeURIComponent(activeTenant)}`;

    let eventSource = null;
    try {
      eventSource = new EventSource(sseUrl);
      eventSource.onmessage = (event) => {
        try {
          const newTrace = JSON.parse(event.data);
          if (newTrace && (newTrace.trace_id || newTrace.id || newTrace.evidence_id)) {
            setTraces((prev) => {
              const traceKey = newTrace.trace_id || newTrace.id || newTrace.evidence_id;
              const exists = prev.some(
                (item) => (item.trace_id || item.id || item.evidence_id) === traceKey
              );
              if (exists) return prev;
              return [newTrace, ...prev];
            });
          }
        } catch {
          // Ignorar tramas SSE malformadas
        }
      };
    } catch {
      // Ignorar errores al abrir EventSource
    }

    return () => {
      if (eventSource) eventSource.close();
    };
  }, [fetchTraces, activeTenant, getBaseUrl]);

  const runGovernanceAction = async (type, title, executor) => {
    if (!activeTenant) {
      setActionModal({
        type,
        title,
        loading: false,
        result: null,
        error: 'Se requiere un tenant activo para ejecutar esta acción.'
      });
      return;
    }

    setActionModal({ type, title, loading: true, result: null, error: '' });
    try {
      const output = await executor();
      setActionModal({ type, title, loading: false, result: output, error: '' });
    } catch (err) {
      setActionModal({
        type,
        title,
        loading: false,
        result: null,
        error: err?.message || 'Error al ejecutar la operación.'
      });
    }
  };

  const handleValidateLicense = () =>
    runGovernanceAction('license', 'Validación de Licencia', async () => {
      const res = await saareFetch('/auth/verifylicense', {
        method: 'POST',
        overrideTenant: activeTenant,
        body: JSON.stringify({ tenantId: activeTenant, purpose: 'VERIFY_LICENSE' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      return data;
    });

  const handleVerifySignature = () =>
    runGovernanceAction('verify', 'Verificación Criptográfica (Ed25519)', async () => {
      const latest = traces[0] || {};
      const candidateHash = String(
        latest.merkleRoot || latest.merkle_root || latest.payloadHash || latest.id || ''
      ).trim();
      if (!candidateHash) {
        throw new Error('No hay hash o evidencia disponible en las trazas actuales para verificar.');
      }
      return await apiService.verifyEvidenceSignature(candidateHash, { tenantId: activeTenant });
    });

  const handleGenerateAuditToken = () =>
    runGovernanceAction('token', 'Generar Token de Auditoría', async () => {
      return await apiService.createApiToken({
        label: `audit-${activeTenant.toLowerCase()}`,
        expiresInDays: 7,
        tenantId: activeTenant
      });
    });

  const handleExAnteSeal = () =>
    runGovernanceAction('exante', 'Registro Notarial Ex-Ante D1', async () => {
      return await apiService.sealMerkleBatch({
        tenantId: activeTenant,
        enable2of3Custody: true
      });
    });

  const downloadGpoScript = () => {
    const registryContent = `Windows Registry Editor Version 5.00\r\n\r\n[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\SAARE\\L7Enforcement]\r\n"VaultHost"="${getBaseUrl()}"\r\n"Mode"="FAIL_CLOSED"\r\n`;
    const blob = new Blob([registryContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SAARE_L7_GPO_Policy.reg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCustodyChain = () => {
    const custodyManifest = {
      spec: 'SGP-1.0',
      tenant: activeTenant || 'NO_DEFINIDO',
      exportedAt: new Date().toISOString(),
      evidencesCount: traces.length,
      traces
    };
    const blob = new Blob([JSON.stringify(custodyManifest, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SAARE_Cadena_Custodia_${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredTraces = traces
    .filter((t) => {
      if (categoryFilter === 'PRIVACIDAD') {
        return (
          t.category === 'PII_DETECTED' ||
          t.type === 'PRIVACIDAD' ||
          (typeof t.prompt === 'string' && t.prompt.toUpperCase().includes('PII'))
        );
      }
      if (categoryFilter === 'WORKFLOWS') return t.type === 'WORKFLOWS';
      return true;
    })
    .sort((a, b) => {
      const timeA = new Date(a.timestamp || a.created_at || a.created || 0).getTime();
      const timeB = new Date(b.timestamp || b.created_at || b.created || 0).getTime();
      return timeB - timeA;
    });

  const latencyValues = filteredTraces
    .map((t) => Number(t?.metrics?.latency_ms ?? t?.latency))
    .filter((n) => Number.isFinite(n) && n >= 0);
  const avgLatencyLabel =
    latencyValues.length > 0
      ? `${(latencyValues.reduce((a, b) => a + b, 0) / latencyValues.length).toFixed(2)} ms`
      : '—';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans p-4 space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="font-bold text-sky-400">S.A.A.R.E. CONSOLE GRC</span>
          <span className="px-2 py-0.5 bg-slate-800 rounded text-slate-400">v10.0 / SGP 1.0</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {typeof onOpenSeats === 'function' && (
            <button
              type="button"
              onClick={onOpenSeats}
              className="px-3 py-1 bg-cyan-900 border border-cyan-700 text-cyan-200 rounded font-bold hover:bg-cyan-800 transition flex items-center gap-1 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" /> ASIENTOS RBAC
            </button>
          )}

          <select
            value={activeRole}
            onChange={(e) => setActiveRole(e.target.value)}
            className="px-3 py-1 bg-slate-800 border border-slate-700 text-sky-400 font-bold rounded focus:outline-none cursor-pointer"
          >
            <option value="READ_ONLY">READ ONLY</option>
            <option value="BOARD_EXECUTIVE_LEVEL_1">EXECUTIVE (L1)</option>
            <option value="DPO_GRC_LEVEL_2">DPO GRC (L2)</option>
            <option value="CISO_SECOPS_LEVEL_3">SECOPS (L3)</option>
            <option value="CISO_ADMIN">CISO ADMIN (L4)</option>
          </select>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h1 className="text-base font-extrabold tracking-wide text-slate-100 uppercase">
              Panel de Control GRC &amp; Cumplimiento Corporativo IA
            </h1>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              ORGANIZACIÓN:{' '}
              <span className="text-sky-400 font-bold">{activeTenant || 'NO_DEFINIDO'}</span> | OPERADOR:{' '}
              <span className="text-slate-200">{operatorEmail || 'No autenticado'}</span> | ROL:{' '}
              <span className="text-emerald-400 font-bold">{activeRole}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleValidateLicense}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Key className="w-3.5 h-3.5" /> Validar Licencia
            </button>
            <button
              type="button"
              onClick={fetchTraces}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Sincronizar Trazas
            </button>
            {typeof onOpenOfficialReports === 'function' && (
              <button
                type="button"
                onClick={onOpenOfficialReports}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Informes Auditados (PDF)
              </button>
            )}
            {typeof onLogout === 'function' && (
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-1.5 bg-rose-900/80 hover:bg-rose-800 text-rose-200 border border-rose-700 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> CERRAR SESIÓN
              </button>
            )}
          </div>
        </div>

        {statusNotice && (
          <div className="p-3 rounded-lg bg-amber-950/50 border border-amber-500/40 text-amber-300 text-xs font-mono">
            {statusNotice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          <div className="bg-slate-950 border border-slate-800 p-4 rounded-xl">
            <p className="text-[11px] font-mono text-slate-400 uppercase">Total Inspecciones L7</p>
            <p className="text-2xl font-black font-mono text-slate-100 mt-1">{filteredTraces.length}</p>
            <p className="text-[10px] text-slate-500 mt-1">Bóveda D1 / SAARE Engine</p>
          </div>

          <div className="bg-slate-950 border border-slate-800 p-4 rounded-xl">
            <p className="text-[11px] font-mono text-slate-400 uppercase">Amenazas y Bloqueos (Ex-Ante)</p>
            <p className="text-2xl font-black font-mono text-rose-400 mt-1">
              {filteredTraces.filter(isDeniedTrace).length}
            </p>
            <p className="text-[10px] text-slate-500 mt-1">Tasa de Intercepción Activa</p>
          </div>

          <div className="bg-slate-950 border border-slate-800 p-4 rounded-xl">
            <p className="text-[11px] font-mono text-slate-400 uppercase">Eventos PII / Jailbreak</p>
            <p className="text-2xl font-black font-mono text-amber-400 mt-1">
              {filteredTraces.filter(isPiiOrJailbreakTrace).length}
            </p>
            <p className="text-[10px] text-slate-500 mt-1">Prevenidos en Memoria RAM</p>
          </div>

          <div className="bg-slate-950 border border-slate-800 p-4 rounded-xl">
            <p className="text-[11px] font-mono text-slate-400 uppercase">Latencia Media Inspección</p>
            <p className="text-2xl font-black font-mono text-emerald-400 mt-1">{avgLatencyLabel}</p>
            <p className="text-[10px] text-slate-500 mt-1">Zero-Storage Compute Overhead</p>
          </div>
        </div>

        <div className="border-t border-slate-800 pt-4 space-y-2">
          <p className="text-[11px] font-mono font-bold uppercase text-slate-400 tracking-wider">
            Acciones de Gobernanza &amp; Auditoría Operativa (EU AI Act / DORA / ISO 27037 / RGPD)
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowDeploymentModal(true)}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5" /> 4 Tipos de Despliegue (GPO / Proxy / Cloud / Agente)
            </button>

            <button
              type="button"
              onClick={handleExAnteSeal}
              className="px-3 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Registro Notarial Ex-Ante D1
            </button>

            <button
              type="button"
              onClick={handleVerifySignature}
              className="px-3 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <FileCheck className="w-3.5 h-3.5" /> Verificar Firma Criptográfica (Ed25519)
            </button>

            <button
              type="button"
              onClick={handleExportCustodyChain}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" /> Exportar Cadena de Custodia
            </button>

            {typeof onOpenSubsidies === 'function' && (
              <button
                type="button"
                onClick={onOpenSubsidies}
                className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" /> Dossier Subvenciones
              </button>
            )}

            <button
              type="button"
              onClick={handleGenerateAuditToken}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <Key className="w-3.5 h-3.5" /> Generar Token de Auditoría
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-400 font-mono text-[11px] uppercase mr-1">
              Filtros de Evidencia:
            </span>
            <button
              type="button"
              onClick={() => setCategoryFilter('TODOS')}
              className={`px-3 py-1 rounded-lg font-bold text-xs transition cursor-pointer ${
                categoryFilter === 'TODOS'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-950 text-slate-400 border border-slate-800'
              }`}
            >
              TODOS ({filteredTraces.length})
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('PRIVACIDAD')}
              className={`px-3 py-1 rounded-lg font-bold text-xs transition cursor-pointer ${
                categoryFilter === 'PRIVACIDAD'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-950 text-slate-400 border border-slate-800'
              }`}
            >
              PRIVACIDAD
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('WORKFLOWS')}
              className={`px-3 py-1 rounded-lg font-bold text-xs transition cursor-pointer ${
                categoryFilter === 'WORKFLOWS'
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-950 text-slate-400 border border-slate-800'
              }`}
            >
              ORQUESTADORES / WORKFLOWS
            </button>
          </div>
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="flex flex-wrap border-b border-slate-800 bg-slate-950">
          <button
            type="button"
            onClick={() => setActiveWorkspaceTab('EVIDENCIAS')}
            className={`px-6 py-3 text-xs font-extrabold font-mono tracking-wider transition border-b-2 flex items-center gap-2 cursor-pointer ${
              activeWorkspaceTab === 'EVIDENCIAS'
                ? 'border-sky-500 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Database className="w-4 h-4" /> REGISTRO DE EVIDENCIA
          </button>

          <button
            type="button"
            onClick={() => setActiveWorkspaceTab('ENFORCEMENT')}
            className={`px-6 py-3 text-xs font-extrabold font-mono tracking-wider transition border-b-2 flex items-center gap-2 cursor-pointer ${
              activeWorkspaceTab === 'ENFORCEMENT'
                ? 'border-sky-500 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" /> S.A.A.R.E. ENFORCEMENT
          </button>

          <button
            type="button"
            onClick={() => setActiveWorkspaceTab('POLICY')}
            className={`px-6 py-3 text-xs font-extrabold font-mono tracking-wider transition border-b-2 flex items-center gap-2 cursor-pointer ${
              activeWorkspaceTab === 'POLICY'
                ? 'border-sky-500 text-sky-400 bg-slate-900'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" /> POLICY ENGINE &amp; NORMATIVAS
          </button>
        </div>

        <div className="p-6">
          {activeWorkspaceTab === 'EVIDENCIAS' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
                  Historial de Evidencias Forenses en Auditoría
                </h3>
                <span className="text-[11px] font-mono text-slate-500">
                  Trazas verificables: {filteredTraces.length}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 text-[11px] uppercase">
                      <th className="p-3">Marca Temporal</th>
                      <th className="p-3">ID Evidencia / Trace</th>
                      <th className="p-3">Usuario / Operador</th>
                      <th className="p-3">Prompt / Clasificación</th>
                      <th className="p-3">Dictamen</th>
                      <th className="p-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredTraces.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="p-6 text-center text-slate-500">
                          No hay registros de evidencia disponibles para este tenant.
                        </td>
                      </tr>
                    ) : (
                      filteredTraces.map((t, idx) => {
                        const isDeny = isDeniedTrace(t);
                        const isSanitized = t.verdict === 'SANCP_SANITIZED';
                        const rawTs = t.timestamp || t.created_at || t.created;
                        const timeString = rawTs ? new Date(rawTs).toLocaleTimeString() : '—';

                        return (
                          <tr key={t.trace_id || t.id || idx} className="hover:bg-slate-800/30">
                            <td className="p-3 text-slate-400 text-[11px]">{timeString}</td>
                            <td className="p-3 text-sky-400 font-bold">
                              {t.evidence_id || t.trace_id || t.id || `EV-L7-${idx + 1}`}
                            </td>
                            <td className="p-3 text-slate-300 text-[11px]">
                              {t.user_email || t.user || operatorEmail || '—'}
                            </td>
                            <td className="p-3 max-w-xs truncate">
                              {t.prompt ? (
                                <span className="text-slate-300">{t.prompt}</span>
                              ) : (
                                <span className="text-slate-500">
                                  {t.category || 'AUDITORIA_CONFORME'}
                                </span>
                              )}
                            </td>
                            <td className="p-3">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  isDeny
                                    ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                    : isSanitized
                                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                      : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                }`}
                              >
                                {isDeny
                                  ? 'DENY (RECHAZADO)'
                                  : isSanitized
                                    ? 'SANCP_SANITIZED'
                                    : 'ALLOW (PERMITIDO)'}
                              </span>
                            </td>
                            <td className="p-3 text-right">
                              <button
                                type="button"
                                onClick={() => setInspectedTrace(t)}
                                className="px-2 py-1 bg-sky-950 text-sky-300 border border-sky-800 hover:bg-sky-900 rounded text-[10px] font-bold cursor-pointer"
                              >
                                Auditar
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeWorkspaceTab === 'ENFORCEMENT' && (
            <div className="p-4 bg-slate-950 border border-slate-800 rounded-xl space-y-3">
              <h3 className="text-sm font-bold text-sky-400">
                Motor de Intercepción y Aislamiento RAM (Ex-Ante)
              </h3>
              <p className="text-xs text-slate-400">
                Control estricto con política Fail-Closed activada. Todo tráfico de inferencia es filtrado a nivel de Capa 7 antes del procesamiento por los modelos de IA.
              </p>
            </div>
          )}

          {activeWorkspaceTab === 'POLICY' && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 bg-slate-950 border border-sky-500/30 rounded-xl space-y-2">
                <span className="px-2 py-0.5 bg-sky-500/10 text-sky-400 text-[10px] font-mono font-bold rounded border border-sky-500/20">
                  EU AI ACT
                </span>
                <h4 className="text-xs font-bold text-slate-200">Art. 15 / 27 - FRIA &amp; Resiliencia</h4>
                <p className="text-[11px] text-slate-400">
                  Evaluación de impacto en derechos fundamentales y mitigación ex-ante de riesgos en sistemas de IA.
                </p>
              </div>

              <div className="p-4 bg-slate-950 border border-indigo-500/30 rounded-xl space-y-2">
                <span className="px-2 py-0.5 bg-indigo-500/10 text-indigo-400 text-[10px] font-mono font-bold rounded border border-indigo-500/20">
                  DORA
                </span>
                <h4 className="text-xs font-bold text-slate-200">Reglamento UE 2022/2554</h4>
                <p className="text-[11px] text-slate-400">
                  Gestión de riesgos TIC y resiliencia operativa digital para entidades y proveedores regulados.
                </p>
              </div>

              <div className="p-4 bg-slate-950 border border-emerald-500/30 rounded-xl space-y-2">
                <span className="px-2 py-0.5 bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold rounded border border-emerald-500/20">
                  RGPD / LOPDGDD
                </span>
                <h4 className="text-xs font-bold text-slate-200">Sanitización PII en Memoria RAM</h4>
                <p className="text-[11px] text-slate-400">
                  Tratamiento y saneamiento en memoria volátil antes del envío de prompts o payloads.
                </p>
              </div>

              <div className="p-4 bg-slate-950 border border-purple-500/30 rounded-xl space-y-2">
                <span className="px-2 py-0.5 bg-purple-500/10 text-purple-400 text-[10px] font-mono font-bold rounded border border-purple-500/20">
                  ISO/IEC 27037
                </span>
                <h4 className="text-xs font-bold text-slate-200">Custodia Digital Criptográfica</h4>
                <p className="text-[11px] text-slate-400">
                  Identificación, recolección y preservación verificable de evidencias digitales.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {showDeploymentModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 max-w-2xl w-full space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-sky-400 flex items-center gap-2">
                <Cpu className="w-4 h-4" /> Modalidad de Despliegue S.A.A.R.E.
              </h3>
              <button
                type="button"
                onClick={() => setShowDeploymentModal(false)}
                className="text-slate-400 hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                <h4 className="text-xs font-bold text-sky-400 flex items-center gap-1.5">
                  <Server className="w-4 h-4" /> 1. GPO / Active Directory
                </h4>
                <p className="text-[11px] text-slate-400">
                  Directivas de política para entornos corporativos Windows.
                </p>
                <button
                  type="button"
                  onClick={downloadGpoScript}
                  className="w-full py-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" /> Descargar .reg GPO
                </button>
              </div>

              <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                <h4 className="text-xs font-bold text-indigo-400 flex items-center gap-1.5">
                  <Layers className="w-4 h-4" /> 2. Proxy L7 On-Premise
                </h4>
                <p className="text-[11px] text-slate-400">
                  Despliegue en contenedor con aislamiento de red y RAM.
                </p>
                <code className="block p-2 bg-slate-900 rounded text-[10px] text-slate-300 overflow-x-auto">
                  docker run -d -p 8080:8080 saare/pep-l7:latest
                </code>
              </div>

              <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                <h4 className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                  <Cloud className="w-4 h-4" /> 3. Cloud Native / Worker
                </h4>
                <p className="text-[11px] text-slate-400">
                  Control plane en Cloudflare Edge y persistencia en D1.
                </p>
              </div>

              <div className="p-4 bg-slate-950 border border-slate-800 rounded-lg space-y-2">
                <h4 className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                  <Globe className="w-4 h-4" /> 4. Reverse Proxy / SDK
                </h4>
                <p className="text-[11px] text-slate-400">
                  Integración mediante cabeceras `x-saare-tenant` y API REST.
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowDeploymentModal(false)}
                className="px-4 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectedTrace && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 max-w-xl w-full space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-sky-400 flex items-center gap-2">
                <Eye className="w-4 h-4" /> Detalle de Evidencia
              </h3>
              <button
                type="button"
                onClick={() => setInspectedTrace(null)}
                className="text-slate-400 hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>
            <pre className="p-3 bg-slate-950 border border-slate-800 rounded text-[11px] text-slate-200 overflow-x-auto max-h-80">
              {JSON.stringify(inspectedTrace, null, 2)}
            </pre>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInspectedTrace(null)}
                className="px-4 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {actionModal.type && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 max-w-lg w-full space-y-4">
            <h3 className="text-sm font-bold text-sky-400 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" /> {actionModal.title}
            </h3>

            {actionModal.loading && (
              <p className="text-xs font-mono text-slate-400">
                Consultando Control Plane para {activeTenant || 'NO_DEFINIDO'}...
              </p>
            )}

            {actionModal.error && (
              <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-300 text-xs font-mono">
                {actionModal.error}
              </div>
            )}

            {actionModal.result && (
              <pre className="p-3 bg-slate-950 border border-slate-800 rounded text-[11px] text-emerald-300 overflow-x-auto max-h-72">
                {JSON.stringify(actionModal.result, null, 2)}
              </pre>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  setActionModal({ type: null, title: '', loading: false, result: null, error: '' })
                }
                className="px-4 py-1.5 bg-slate-800 text-slate-300 text-xs font-bold rounded cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}