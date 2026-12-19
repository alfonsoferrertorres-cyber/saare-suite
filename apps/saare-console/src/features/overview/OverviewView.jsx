import React, { useState, useMemo } from 'react';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import { useConsole } from '../../config/context/ConsoleContext';
import { useExtensionBridge } from '../../hooks/useExtensionBridge';
import { sanitizeTenantCode, isValidTenantCode } from '../../services/api/apiService';

const ROUTE_ALIASES = {
  overview: ['overview', 'summary', 'dashboard'],
  evidence: ['evidence', 'evidences', 'forensics', 'vault'],
  runtime: ['runtime', 'security', 'l7', 'secops'],
  governance: ['governance', 'compliance', 'grc', 'matrix']
};

function readIssuedSeatsCount(tenantCode) {
  if (!tenantCode) return 0;
  try {
    const raw = localStorage.getItem('saare_tenant_sk_registry_v1');
    const parsed = raw ? JSON.parse(raw) : {};
    return Number(parsed?.[tenantCode]?.totalIssued || 0);
  } catch {
    return 0;
  }
}

export default function OverviewView({
  tenantId,
  auditStats = {},
  seats = [],
  seatsLimit = 2,
  onRevokeSeat,
  onNavigateTab
}) {
  const consoleCtx = typeof useConsole === 'function' ? useConsole() : null;

  const normalizedTenant = useMemo(() => {
    const clean = sanitizeTenantCode(tenantId || '');
    return isValidTenantCode(tenantId || '') ? clean : '';
  }, [tenantId]);

  const effectiveSeatsLimit = Math.max(1, Number(seatsLimit) || 2);

  const { extensionConnected, bridgeTraces, lastSyncAt, requestExtensionSync } =
    useExtensionBridge(normalizedTenant);

  const [seatEmailToRevoke, setSeatEmailToRevoke] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [revokeFeedback, setRevokeFeedback] = useState(null);

  const totalIntercepted = Number(
    auditStats?.totalIntercepted ?? auditStats?.totalTraces ?? bridgeTraces.length ?? 0
  );
  const blockedCount = Number(auditStats?.blockedCount ?? auditStats?.blockedTraces ?? 0);
  const redactedCount = Number(auditStats?.redactedCount ?? auditStats?.redactedTraces ?? 0);

  const rawCompliance =
    auditStats?.complianceScore ?? auditStats?.compliancePercent ?? auditStats?.score;
  const hasComplianceScore =
    rawCompliance !== undefined &&
    rawCompliance !== null &&
    rawCompliance !== '' &&
    Number.isFinite(Number(rawCompliance));
  const complianceScore = hasComplianceScore
    ? Math.max(0, Math.min(100, Number(rawCompliance)))
    : 0;

  const issuedSeatsCount = useMemo(
    () =>
      Math.max(
        Array.isArray(seats) ? seats.length : 0,
        readIssuedSeatsCount(normalizedTenant)
      ),
    [seats, normalizedTenant]
  );

  const handleNavigate = (routeKey) => {
    const raw = String(routeKey || '').trim().toLowerCase();
    if (!raw) return;

    const routeList = Array.isArray(consoleCtx?.routeList) ? consoleCtx.routeList : [];
    const candidates = new Set([raw, ...(ROUTE_ALIASES[raw] || [])]);

    const matched = routeList.find((r) => {
      const id = String(r?.id || '').replace(/^\/+/, '').toLowerCase();
      const path = String(r?.path || '').replace(/^\/+/, '').toLowerCase();
      return candidates.has(id) || candidates.has(path);
    });

    const target = matched?.raw ?? matched?.id ?? matched?.path ?? matched ?? raw;

    if (typeof onNavigateTab === 'function') {
      onNavigateTab(target);
      return;
    }

    if (typeof consoleCtx?.navigateTo === 'function') {
      consoleCtx.navigateTo(target);
    }
  };

  const handleRevokeClick = async (e) => {
    e.preventDefault();
    if (revoking) return;

    const targetEmail = seatEmailToRevoke.trim().toLowerCase();
    if (!targetEmail || typeof onRevokeSeat !== 'function') return;

    if (!normalizedTenant) {
      setRevokeFeedback({
        type: 'error',
        message: 'Inicia sesión con un correo válido antes de revocar un asiento.'
      });
      return;
    }

    if (!confirmRevoke) {
      setConfirmRevoke(true);
      setRevokeFeedback({
        type: 'warning',
        message: `Confirma retirar el asiento de "${targetEmail}" en [${normalizedTenant}]. Pulsa de nuevo para ejecutar.`
      });
      return;
    }

    setRevoking(true);
    try {
      await onRevokeSeat({
        email: targetEmail,
        tenantId: normalizedTenant,
        tenant: normalizedTenant
      });
      setSeatEmailToRevoke('');
      setConfirmRevoke(false);
      setRevokeFeedback({
        type: 'success',
        message: `Asiento revocado para ${targetEmail}.`
      });
    } catch (err) {
      setConfirmRevoke(false);
      setRevokeFeedback({
        type: 'error',
        message: err?.message || 'No se pudo revocar el asiento.'
      });
    } finally {
      setRevoking(false);
    }
  };

  return (
    <section className="space-y-6" aria-label="Resumen Ejecutivo y Estado del Nodo L7">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-white">Centro de Control Ejecutivo · L7</h2>
          <p className="text-sm text-zinc-400">
            Tenant:{' '}
            <span className="font-mono text-zinc-200">{normalizedTenant || 'SIN_TENANT'}</span> ·
            Última sincronización bridge:{' '}
            <span className="font-mono text-zinc-300">
              {lastSyncAt ? new Date(lastSyncAt).toLocaleTimeString() : 'Pendiente'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusPill
            status={extensionConnected ? 'ONLINE' : 'PENDING'}
            label={extensionConnected ? 'Extensión L7 Conectada' : 'Bridge en Espera'}
          />
          <button
            type="button"
            onClick={() => typeof requestExtensionSync === 'function' && requestExtensionSync()}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            Sincronizar Bridge
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="text-xs uppercase text-zinc-400">Eventos Interceptados</div>
          <div className="mt-2 text-2xl font-bold text-white">{totalIntercepted}</div>
          <p className="mt-1 text-xs text-zinc-400">Evaluación determinista en RAM</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="text-xs uppercase text-zinc-400">Prompts Bloqueados</div>
          <div className="mt-2 text-2xl font-bold text-red-400">{blockedCount}</div>
          <p className="mt-1 text-xs text-zinc-400">Freno previo a salida LLM</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="text-xs uppercase text-zinc-400">Datos PII Anonimizados</div>
          <div className="mt-2 text-2xl font-bold text-amber-300">{redactedCount}</div>
          <p className="mt-1 text-xs text-zinc-400">Saneamiento local automático</p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
          <div className="text-xs uppercase text-zinc-400">Cumplimiento GRC</div>
          <div className="mt-2 text-2xl font-bold text-emerald-400">
            {hasComplianceScore ? `${complianceScore}%` : '—'}
          </div>
          <div className="mt-2">
            <ProgressBar value={complianceScore} variant="emerald" />
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Revocación Rápida de Asiento</h3>
            <span className="font-mono text-xs text-zinc-400">
              {issuedSeatsCount}/{effectiveSeatsLimit} asientos
            </span>
          </div>

          <form onSubmit={handleRevokeClick} className="space-y-3">
            <label htmlFor="revoke-seat-email" className="block text-xs text-zinc-300">
              Correo del asiento a revocar
            </label>
            <div className="flex gap-2">
              <input
                id="revoke-seat-email"
                type="email"
                value={seatEmailToRevoke}
                disabled={revoking}
                onChange={(e) => {
                  setSeatEmailToRevoke(e.target.value);
                  setConfirmRevoke(false);
                  setRevokeFeedback(null);
                }}
                placeholder="operador@empresa.com"
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500"
              />
              <button
                type="submit"
                disabled={revoking || !seatEmailToRevoke.trim()}
                className={`rounded-lg px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-40 cursor-pointer ${
                  confirmRevoke
                    ? 'bg-red-700 ring-2 ring-red-400 hover:bg-red-600'
                    : 'bg-zinc-800 hover:bg-red-600'
                }`}
              >
                {revoking ? 'Revocando...' : confirmRevoke ? 'Confirmar Retiro' : 'Retirar asiento'}
              </button>
            </div>
          </form>

          {revokeFeedback && (
            <div
              role="status"
              className={`rounded-lg border p-3 text-xs ${
                revokeFeedback.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : revokeFeedback.type === 'warning'
                    ? 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                    : 'border-red-500/40 bg-red-950/40 text-red-300'
              }`}
            >
              {revokeFeedback.message}
            </div>
          )}
        </div>

        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <h3 className="font-semibold text-white">Operaciones Inmediatas</h3>
          <p className="text-xs text-zinc-400">
            Accede directamente a la inspección forense, al estado de runtime o a los marcos GRC.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleNavigate('evidence')}
              className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
            >
              Ver Evidencias &amp; Sellado
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('runtime')}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
            >
              Inspeccionar Runtime
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('governance')}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 cursor-pointer"
            >
              Matriz GRC
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}