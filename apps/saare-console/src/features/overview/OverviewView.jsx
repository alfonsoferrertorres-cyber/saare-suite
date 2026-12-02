// saare-console/src/features/overview/OverviewView.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { useConsole } from '../../context/ConsoleContext';
import { apiService, sanitizeTenantCode } from '../../services/apiService';
import { CONSOLE_ACTIONS, EXECUTION_STATUS } from '../../domain/contracts';

const UI_THEME = {
  cardBg: '#FFFFFF',
  softBg: '#F8FAFC',
  mutedBarBg: '#E2E8F0',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primaryBtnBg: '#334155',
  primaryBtnText: '#FFFFFF',
  secondaryBtnBg: '#FFFFFF',
  secondaryBtnText: '#1E293B',
  teal: '#0F766E',
  tealBg: '#CCFBF1',
  green: '#15803D',
  greenBg: '#DCFCE7',
  blue: '#1D4ED8',
  blueBg: '#DBEAFE',
  amber: '#B45309',
  amberBg: '#FEF3C7',
  red: '#B91C1C',
  redBg: '#FEE2E2'
};

function extractItemTenant(item) {
  return sanitizeTenantCode(
    item?.tenant || item?.tenantId || item?.tenant_id || item?.rawJson?.tenant_id || ''
  );
}

function computeTraceCounts(list = []) {
  const traces = Array.isArray(list) ? list : [];
  const total = traces.length;
  const denied = traces.filter((t) => {
    const verdict = String(t?.verdict || t?.decision || '').toUpperCase();
    return verdict === 'DENY' || verdict === 'RECHAZADO';
  }).length;
  const allowed = Math.max(0, total - denied);
  const pendingConsolidation = traces.filter(
    (t) => !t?.batchId && t?.tsaStatus !== 'TSA_VERIFIED' && Number(t?.anchored || 0) === 0
  ).length;

  return { total, allowed, denied, pendingConsolidation };
}

function StatusPill({ text, tone = 'neutral' }) {
  const paletteMap = {
    success: { bg: UI_THEME.greenBg, color: UI_THEME.green, border: '#86EFAC' },
    teal: { bg: UI_THEME.tealBg, color: UI_THEME.teal, border: '#99F6E4' },
    blue: { bg: UI_THEME.blueBg, color: UI_THEME.blue, border: '#93C5FD' },
    warning: { bg: UI_THEME.amberBg, color: UI_THEME.amber, border: '#FCD34D' },
    danger: { bg: UI_THEME.redBg, color: UI_THEME.red, border: '#FCA5A5' },
    neutral: { bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' }
  };
  const colors = paletteMap[tone] || paletteMap.neutral;

  return (
    <span
      className="saare-mono"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '0.68rem',
        fontWeight: '700',
        background: colors.bg,
        color: colors.color,
        border: `1px solid ${colors.border}`,
        whiteSpace: 'nowrap'
      }}
    >
      {text}
    </span>
  );
}

function ProgressBar({ value = 0, color = '#0F766E' }) {
  const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      style={{
        width: '100%',
        height: '8px',
        borderRadius: '999px',
        background: UI_THEME.mutedBarBg,
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          width: `${safeValue}%`,
          height: '100%',
          borderRadius: '999px',
          background: color,
          transition: 'width 0.25s ease'
        }}
      />
    </div>
  );
}

export default function OverviewView({
  evidences = [],
  billingInfo = null,
  isBillingLoading = false,
  onSyncVault,
  onOpenExecutiveView,
  onStartStripeUpgrade,
  onOpenStripePortal,
  onOpenAuthModal,
  onRevokeSeat,
  ConsultantPortfolioSlot = null
}) {
  const {
    tenantId,
    selectTenant,
    routeMode,
    nodeStatus,
    loadingNode,
    refreshNodeStatus,
    lastVerification,
    activityLog,
    navigateTo,
    routes,
    can
  } = useConsole();

  const cleanTenant = sanitizeTenantCode(tenantId || '');

  const [kpis, setKpis] = useState({
    totalInterceptions: 0,
    allowedActions: 0,
    deniedActions: 0,
    pendingConsolidation: 0
  });
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadingKpis, setLoadingKpis] = useState(false);
  const [bridgeTraces, setBridgeTraces] = useState([]);

  // Estado para gestión directa de asientos y retirada
  const [seatsOpen, setSeatsOpen] = useState(false);
  const [seatsList, setSeatsList] = useState([]);
  const [loadingSeats, setLoadingSeats] = useState(false);
  const [seatEmailToRevoke, setSeatEmailToRevoke] = useState('');
  const [revokingSeat, setRevokingSeat] = useState(false);
  const [seatFeedback, setSeatFeedback] = useState(null);

  const requestBridgeTraces = useCallback((targetTenant) => {
    if (!targetTenant || typeof window === 'undefined') return;
    const msg = {
      source: 'SAARE_CONSOLE_WEB',
      type: 'SAARE_GET_EVIDENCE_TRACES',
      payload: { tenantId: targetTenant }
    };
    try {
      window.postMessage(msg, window.location.origin);
    } catch {
      // Ignorar si no hay receptor
    }
    try {
      window.dispatchEvent(new CustomEvent('saare:console:bridge', { detail: msg }));
    } catch {
      // Ignorar errores de evento
    }
  }, []);

  useEffect(() => {
    setBridgeTraces([]);
    if (cleanTenant) {
      requestBridgeTraces(cleanTenant);
    }
  }, [cleanTenant, requestBridgeTraces]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleBridgePayload = (detail) => {
      if (!detail || detail.source !== 'SAARE_L7_EXTENSION') return;
      if (detail.type !== 'SAARE_EVIDENCE_TRACES_STATE' && detail.type !== 'SAARE_INSPECT_PROMPT_RESULT') {
        return;
      }
      const msgTenant = sanitizeTenantCode(detail.tenantId || '');
      if (cleanTenant && msgTenant && msgTenant !== cleanTenant) return;

      const list = Array.isArray(detail.traces) ? detail.traces : [];
      if (list.length > 0) {
        const filtered = list.filter((item) => {
          const itemTenant = extractItemTenant(item);
          return !itemTenant || itemTenant === cleanTenant;
        });
        setBridgeTraces(filtered);
      }
    };

    const onMessage = (event) => {
      if (event.source !== window) return;
      handleBridgePayload(event.data);
    };
    const onCustom = (event) => handleBridgePayload(event?.detail);

    window.addEventListener('message', onMessage);
    window.addEventListener('saare:extension:bridge', onCustom);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('saare:extension:bridge', onCustom);
    };
  }, [cleanTenant]);

  const loadSeatsForTenant = useCallback(async (targetTenant) => {
    const resolvedTenant = sanitizeTenantCode(targetTenant || '');
    if (!resolvedTenant) {
      setSeatsList([]);
      return;
    }

    setLoadingSeats(true);
    setSeatFeedback(null);
    try {
      let rows = [];
      if (typeof apiService?.getExecutiveSeats === 'function') {
        const res = await apiService.getExecutiveSeats(resolvedTenant);
        rows = Array.isArray(res?.seats) ? res.seats : Array.isArray(res) ? res : [];
      } else if (typeof apiService?.request === 'function') {
        const res = await apiService.request(
          `/api/v1/executive/seats?tenant=${encodeURIComponent(resolvedTenant)}`
        );
        rows = Array.isArray(res?.seats) ? res.seats : Array.isArray(res) ? res : [];
      }

      const normalized = rows
        .map((item) => ({
          email: String(item?.email || item?.userEmail || item?.user_email || '').trim(),
          role: String(item?.role || item?.userRole || 'MEMBER').trim(),
          status: String(item?.status || 'ACTIVE').trim()
        }))
        .filter((r) => r.email);

      setSeatsList(normalized);
      if (normalized.length > 0 && !seatEmailToRevoke) {
        setSeatEmailToRevoke(normalized[0].email);
      }
    } catch {
      setSeatsList([]);
    } finally {
      setLoadingSeats(false);
    }
  }, [seatEmailToRevoke]);

  const handleRevokeSeatSubmit = async (overrideEmail = null) => {
    const emailTarget = String(overrideEmail || seatEmailToRevoke || '').trim();
    if (!cleanTenant) {
      setSeatFeedback({ type: 'error', text: 'Selecciona primero un tenant activo.' });
      return;
    }
    if (!emailTarget || !emailTarget.includes('@')) {
      setSeatFeedback({
        type: 'error',
        text: 'Introduce o selecciona un correo válido del asiento a retirar.'
      });
      return;
    }

    setRevokingSeat(true);
    setSeatFeedback(null);
    try {
      if (typeof onRevokeSeat === 'function') {
        await onRevokeSeat({ tenant: cleanTenant, email: emailTarget });
      } else if (typeof apiService?.revokeExecutiveSeat === 'function') {
        await apiService.revokeExecutiveSeat(cleanTenant, emailTarget);
      } else if (typeof apiService?.request === 'function') {
        await apiService.request('/api/v1/executive/seats/revoke', {
          method: 'POST',
          body: JSON.stringify({ tenant: cleanTenant, email: emailTarget })
        });
      }

      setSeatFeedback({
        type: 'success',
        text: `Asiento retirado para ${emailTarget} en ${cleanTenant}.`
      });
      setSeatEmailToRevoke('');
      await loadSeatsForTenant(cleanTenant);
    } catch (err) {
      setSeatFeedback({
        type: 'error',
        text: err?.message || 'No se pudo retirar el asiento.'
      });
    } finally {
      setRevokingSeat(false);
    }
  };

  const loadOverviewMetrics = useCallback(async () => {
    const list = Array.isArray(evidences) ? evidences : [];
    const matchingEvidences = cleanTenant
      ? list.filter((item) => extractItemTenant(item) === cleanTenant)
      : [];

    const combinedLocal = (() => {
      const map = new Map();
      matchingEvidences.forEach((item) => {
        const key = String(item?.evidenceId || item?.id || '').trim();
        if (key) map.set(key, item);
      });
      bridgeTraces.forEach((item) => {
        const key = String(item?.evidence_id || item?.evidenceId || item?.id || '').trim();
        if (key && !map.has(key)) map.set(key, item);
      });
      return Array.from(map.values());
    })();

    const fallbackCounts = computeTraceCounts(combinedLocal);

    if (!cleanTenant) {
      setKpis({
        totalInterceptions: 0,
        allowedActions: 0,
        deniedActions: 0,
        pendingConsolidation: 0
      });
      setHasLoadedOnce(true);
      return;
    }

    setLoadingKpis(true);
    try {
      const [kpiRes, traces] = await Promise.all([
        typeof apiService?.getKpis === 'function'
          ? apiService.getKpis(undefined, undefined, cleanTenant)
          : Promise.resolve(null),
        typeof apiService?.getTelemetryTraces === 'function'
          ? apiService.getTelemetryTraces({ tenant: cleanTenant, limit: 100 })
          : Promise.resolve([])
      ]);

      const remoteList = Array.isArray(traces)
        ? traces.filter((item) => extractItemTenant(item) === cleanTenant)
        : [];

      const sourceTraces = remoteList.length > 0 ? remoteList : combinedLocal;
      const traceCounts = computeTraceCounts(sourceTraces);

      const hasValidKpi =
        kpiRes &&
        !kpiRes.unauthorized &&
        Number.isFinite(Number(kpiRes.totalInterceptions)) &&
        (Number(kpiRes.totalInterceptions) > 0 || traceCounts.total === 0);

      if (hasValidKpi) {
        const resolvedTotal = Math.max(0, Number(kpiRes.totalInterceptions));
        const resolvedDenied = Number.isFinite(Number(kpiRes.deniedActions))
          ? Math.max(0, Math.min(resolvedTotal, Number(kpiRes.deniedActions)))
          : traceCounts.denied;
        const resolvedAllowed = Number.isFinite(Number(kpiRes.allowedActions))
          ? Math.max(0, Math.min(resolvedTotal - resolvedDenied, Number(kpiRes.allowedActions)))
          : Math.max(0, resolvedTotal - resolvedDenied);

        setKpis({
          totalInterceptions: resolvedTotal,
          allowedActions: resolvedAllowed,
          deniedActions: resolvedDenied,
          pendingConsolidation: traceCounts.pendingConsolidation
        });
      } else {
        setKpis({
          totalInterceptions: traceCounts.total,
          allowedActions: traceCounts.allowed,
          deniedActions: traceCounts.denied,
          pendingConsolidation: traceCounts.pendingConsolidation
        });
      }
    } catch {
      setKpis({
        totalInterceptions: fallbackCounts.total,
        allowedActions: fallbackCounts.allowed,
        deniedActions: fallbackCounts.denied,
        pendingConsolidation: fallbackCounts.pendingConsolidation
      });
    } finally {
      setLoadingKpis(false);
      setHasLoadedOnce(true);
    }
  }, [cleanTenant, evidences, bridgeTraces]);

  useEffect(() => {
    loadOverviewMetrics();
  }, [loadOverviewMetrics]);

  useEffect(() => {
    if (seatsOpen && cleanTenant) {
      loadSeatsForTenant(cleanTenant);
    }
  }, [seatsOpen, cleanTenant, loadSeatsForTenant]);

  const handleRefreshAll = async () => {
    if (cleanTenant) {
      requestBridgeTraces(cleanTenant);
    }
    const tasks = [refreshNodeStatus(), loadOverviewMetrics()];
    if (typeof onSyncVault === 'function' && cleanTenant) {
      tasks.push(onSyncVault(cleanTenant));
    }
    if (seatsOpen && cleanTenant) {
      tasks.push(loadSeatsForTenant(cleanTenant));
    }
    await Promise.all(tasks);
  };

  const handleSelectTenantFromContext = async (nextTenant) => {
    const target = sanitizeTenantCode(nextTenant || '');
    if (!target) return;
    if (typeof selectTenant === 'function') {
      await selectTenant(target);
    }
  };

  const isRuntimeOk = Boolean(nodeStatus?.healthy);
  const canEvaluateL7 =
    can(CONSOLE_ACTIONS.EVALUATE_SIMULATION) || can(CONSOLE_ACTIONS.EXECUTE_L7_INFERENCE);
  const canVerifyEvidence =
    can(CONSOLE_ACTIONS.VERIFY_SIGNATURE) || can(CONSOLE_ACTIONS.SYNC_VAULT);
  const verificationStatus = lastVerification?.status || EXECUTION_STATUS.NOT_RUN;

  const verificationLabel =
    verificationStatus === EXECUTION_STATUS.VERIFIED
      ? 'VERIFIED'
      : verificationStatus === EXECUTION_STATUS.FAILED
        ? 'FAILED'
        : 'NOT_RUN';

  const blockRateNum =
    kpis.totalInterceptions > 0 ? (kpis.deniedActions / kpis.totalInterceptions) * 100 : 0;
  const blockRate = blockRateNum.toFixed(1);
  const allowedPercent =
    kpis.totalInterceptions > 0 ? Math.round((kpis.allowedActions / kpis.totalInterceptions) * 100) : 0;

  const showInitialPlaceholder = loadingKpis && !hasLoadedOnce;

  const cardStyle = {
    background: UI_THEME.cardBg,
    border: `1px solid ${UI_THEME.border}`,
    borderRadius: '12px',
    padding: '16px 18px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    minWidth: 0
  };

  const labelStyle = {
    fontSize: '0.68rem',
    fontWeight: '700',
    color: UI_THEME.textMuted,
    textTransform: 'uppercase',
    letterSpacing: '0.05em'
  };

  const primaryBtnStyle = (disabled = false) => ({
    padding: '8px 14px',
    borderRadius: '8px',
    background: disabled ? UI_THEME.mutedBarBg : UI_THEME.primaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.primaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.primaryBtnBg}`,
    fontSize: '0.75rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  const secondaryBtnStyle = (disabled = false) => ({
    padding: '8px 13px',
    borderRadius: '8px',
    background: UI_THEME.secondaryBtnBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.secondaryBtnText,
    border: `1px solid ${disabled ? UI_THEME.border : UI_THEME.borderStrong}`,
    fontSize: '0.75rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  const dangerBtnStyle = (disabled = false) => ({
    padding: '8px 13px',
    borderRadius: '8px',
    background: disabled ? UI_THEME.mutedBarBg : UI_THEME.redBg,
    color: disabled ? UI_THEME.textMuted : UI_THEME.red,
    border: `1px solid ${disabled ? UI_THEME.border : '#FCA5A5'}`,
    fontSize: '0.75rem',
    fontWeight: '700',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

  const renderedPortfolioSlot =
    typeof ConsultantPortfolioSlot === 'function'
      ? ConsultantPortfolioSlot({
          activeTenant: cleanTenant,
          onSelectTenant: handleSelectTenantFromContext,
          onOpenGovernance: () => navigateTo(routes.GOVERNANCE),
          onOpenSeatsManager: (targetTenant) => {
            if (targetTenant) handleSelectTenantFromContext(targetTenant);
            setSeatsOpen(true);
          },
          onRevokeSeat: (targetTenant, email) => {
            if (targetTenant) handleSelectTenantFromContext(targetTenant);
            setSeatsOpen(true);
            if (email) setSeatEmailToRevoke(email);
            return handleRevokeSeatSubmit(email);
          }
        })
      : ConsultantPortfolioSlot;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      <section
        style={{
          ...cardStyle,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={labelStyle}>Estado Operativo y PEP</span>
            <StatusPill
              text={nodeStatus?.status || 'NO_DISPONIBLE'}
              tone={isRuntimeOk ? 'success' : 'danger'}
            />
            <StatusPill
              text={`PEP: ${nodeStatus?.mode || 'FAIL-CLOSED'}`}
              tone="blue"
            />
          </div>

          <div
            style={{
              fontSize: '0.8rem',
              color: UI_THEME.textSecondary,
              wordBreak: 'break-word'
            }}
          >
            Tenant:{' '}
            <strong style={{ color: UI_THEME.textPrimary }}>
              {cleanTenant || 'Sin tenant vinculado'}
            </strong>{' '}
            · Ruta: <strong style={{ color: UI_THEME.textPrimary }}>{routeMode}</strong>
            {billingInfo?.planId ? ` · Plan: ${billingInfo.planId}` : ''}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            disabled={!canEvaluateL7}
            onClick={() => navigateTo(routes.RUNTIME)}
            style={primaryBtnStyle(!canEvaluateL7)}
          >
            Evaluar consulta L7
          </button>

          <button
            type="button"
            disabled={!canVerifyEvidence}
            onClick={() => navigateTo(routes.EVIDENCE)}
            style={secondaryBtnStyle(!canVerifyEvidence)}
          >
            Verificar evidencias
          </button>

          {cleanTenant && (
            <>
              <button
                type="button"
                onClick={() => setSeatsOpen((prev) => !prev)}
                style={secondaryBtnStyle(false)}
              >
                {seatsOpen ? 'Ocultar asientos' : 'Gestionar asientos'}
              </button>

              <button
                type="button"
                disabled={revokingSeat}
                onClick={() => {
                  setSeatsOpen(true);
                  if (seatEmailToRevoke) {
                    handleRevokeSeatSubmit(seatEmailToRevoke);
                  }
                }}
                style={dangerBtnStyle(revokingSeat)}
              >
                {revokingSeat ? 'Retirando...' : 'Retirar asiento'}
              </button>
            </>
          )}

          {!cleanTenant && typeof onOpenAuthModal === 'function' && (
            <button
              type="button"
              onClick={() => onOpenAuthModal('TOKEN')}
              style={secondaryBtnStyle(false)}
            >
              Cargar token
            </button>
          )}

          <button
            type="button"
            disabled={loadingNode || loadingKpis}
            onClick={handleRefreshAll}
            style={{
              ...secondaryBtnStyle(loadingNode || loadingKpis),
              cursor: loadingNode || loadingKpis ? 'wait' : 'pointer'
            }}
          >
            {loadingNode || loadingKpis ? 'Actualizando...' : 'Actualizar'}
          </button>
        </div>
      </section>

      {seatsOpen && cleanTenant && (
        <section style={cardStyle} aria-label="Gestión y retirada de asientos por tenant">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
                Asientos del Tenant: {cleanTenant}
              </h3>
              <StatusPill text={`${seatsList.length} ASIGNADOS`} tone="blue" />
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => navigateTo(routes.GOVERNANCE)}
                style={secondaryBtnStyle(false)}
              >
                Ver GRC
              </button>
              <button
                type="button"
                disabled={loadingSeats}
                onClick={() => loadSeatsForTenant(cleanTenant)}
                style={secondaryBtnStyle(loadingSeats)}
              >
                {loadingSeats ? 'Cargando...' : 'Recargar asientos'}
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="email"
              value={seatEmailToRevoke}
              onChange={(e) => setSeatEmailToRevoke(e.target.value)}
              placeholder="Correo del usuario a retirar (ej. usuario@empresa.es)"
              style={{
                flex: '1 1 260px',
                padding: '8px 12px',
                borderRadius: '8px',
                background: UI_THEME.softBg,
                color: UI_THEME.textPrimary,
                border: `1px solid ${UI_THEME.borderStrong}`,
                fontSize: '0.76rem'
              }}
            />
            <button
              type="button"
              disabled={revokingSeat || !seatEmailToRevoke.trim()}
              onClick={() => handleRevokeSeatSubmit()}
              style={dangerBtnStyle(revokingSeat || !seatEmailToRevoke.trim())}
            >
              {revokingSeat ? 'Retirando asiento...' : 'Retirar asiento'}
            </button>
          </div>

          {seatsList.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {seatsList.map((seat) => (
                <div
                  key={`${seat.email}-${seat.role}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: UI_THEME.softBg,
                    border: `1px solid ${UI_THEME.border}`,
                    fontSize: '0.75rem'
                  }}
                >
                  <div>
                    <strong style={{ color: UI_THEME.textPrimary }}>{seat.email}</strong>{' '}
                    <span className="saare-mono" style={{ color: UI_THEME.textMuted, fontSize: '0.7rem' }}>
                      · {seat.role} · {seat.status}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setSeatEmailToRevoke(seat.email)}
                      style={{ ...secondaryBtnStyle(false), padding: '5px 10px', fontSize: '0.7rem' }}
                    >
                      Seleccionar
                    </button>
                    <button
                      type="button"
                      disabled={revokingSeat}
                      onClick={() => handleRevokeSeatSubmit(seat.email)}
                      style={{ ...dangerBtnStyle(revokingSeat), padding: '5px 10px', fontSize: '0.7rem' }}
                    >
                      Retirar asiento
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {seatFeedback && (
            <div
              role="status"
              style={{
                padding: '9px 12px',
                borderRadius: '8px',
                background: seatFeedback.type === 'success' ? UI_THEME.greenBg : UI_THEME.redBg,
                border: `1px solid ${seatFeedback.type === 'success' ? '#86EFAC' : '#FCA5A5'}`,
                color: seatFeedback.type === 'success' ? UI_THEME.green : UI_THEME.red,
                fontSize: '0.74rem',
                fontWeight: '600'
              }}
            >
              {seatFeedback.text}
            </div>
          )}
        </section>
      )}

      <section
        aria-label="Indicadores operativos"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '12px'
        }}
      >
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Inspecciones L7</span>
            <StatusPill text={`${allowedPercent}% PERMITIDAS`} tone="teal" />
          </div>
          <strong
            className="saare-mono"
            style={{ fontSize: '1.3rem', color: UI_THEME.textPrimary, fontVariantNumeric: 'tabular-nums' }}
          >
            {showInitialPlaceholder ? '—' : kpis.totalInterceptions}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            Permitidas: {kpis.allowedActions} · Denegadas: {kpis.deniedActions} ({blockRate}%)
          </span>
          <ProgressBar value={allowedPercent} color="#0F766E" />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Runtime</span>
            <StatusPill
              text={isRuntimeOk ? 'EN LÍNEA' : 'REVISAR'}
              tone={isRuntimeOk ? 'success' : 'danger'}
            />
          </div>
          <strong
            className="saare-mono"
            style={{
              fontSize: '1.05rem',
              color: isRuntimeOk ? UI_THEME.green : UI_THEME.red
            }}
          >
            {nodeStatus?.status || 'NO_DISPONIBLE'}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            Nodo: {nodeStatus?.nodeId || '—'}
          </span>
          <ProgressBar value={isRuntimeOk ? 100 : 20} color={isRuntimeOk ? '#16A34A' : '#DC2626'} />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Evidencias pendientes</span>
            <StatusPill
              text={kpis.pendingConsolidation === 0 ? 'AL DÍA' : 'PENDIENTES'}
              tone={kpis.pendingConsolidation === 0 ? 'success' : 'warning'}
            />
          </div>
          <strong
            className="saare-mono"
            style={{ fontSize: '1.3rem', color: UI_THEME.textPrimary, fontVariantNumeric: 'tabular-nums' }}
          >
            {showInitialPlaceholder ? '—' : kpis.pendingConsolidation}
          </strong>
          <span style={{ fontSize: '0.72rem', color: UI_THEME.textSecondary }}>
            Por consolidar en lote
          </span>
          <ProgressBar
            value={kpis.pendingConsolidation === 0 ? 100 : 45}
            color={kpis.pendingConsolidation === 0 ? '#16A34A' : '#2563EB'}
          />
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={labelStyle}>Última verificación</span>
            <StatusPill
              text={verificationLabel}
              tone={
                verificationStatus === EXECUTION_STATUS.VERIFIED
                  ? 'success'
                  : verificationStatus === EXECUTION_STATUS.FAILED
                    ? 'danger'
                    : 'neutral'
              }
            />
          </div>
          <strong
            className="saare-mono"
            style={{
              fontSize: '1.05rem',
              color:
                verificationStatus === EXECUTION_STATUS.VERIFIED
                  ? UI_THEME.green
                  : verificationStatus === EXECUTION_STATUS.FAILED
                    ? UI_THEME.red
                    : UI_THEME.textSecondary
            }}
          >
            {verificationLabel}
          </strong>
          <span
            style={{
              fontSize: '0.72rem',
              color: UI_THEME.textSecondary,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
          >
            {lastVerification?.verified
              ? `Digest: ${lastVerification.payloadDigest || '—'}`
              : lastVerification?.error || 'Sin resultado confirmado'}
          </span>
          <ProgressBar
            value={
              verificationStatus === EXECUTION_STATUS.VERIFIED
                ? 100
                : verificationStatus === EXECUTION_STATUS.FAILED
                  ? 30
                  : 15
            }
            color="#2563EB"
          />
        </div>
      </section>

      <section style={cardStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            marginBottom: '4px'
          }}
        >
          <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
            Actividad Reciente / Registro Histórico
          </h3>
          <span
            className="saare-mono"
            style={{ fontSize: '0.72rem', color: UI_THEME.textMuted }}
          >
            {activityLog.length} evento(s) en sesión
          </span>
        </div>

        {activityLog.length === 0 ? (
          <div style={{ fontSize: '0.78rem', color: UI_THEME.textSecondary }}>
            No hay operaciones registradas en la sesión actual.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {activityLog.slice(0, 8).map((ev) => {
              const failed = ev.status === EXECUTION_STATUS.FAILED;
              return (
                <div
                  key={ev.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: UI_THEME.softBg,
                    border: `1px solid ${UI_THEME.border}`,
                    fontSize: '0.75rem'
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                    <span
                      style={{
                        color: UI_THEME.textPrimary,
                        fontWeight: '600',
                        wordBreak: 'break-word'
                      }}
                    >
                      {ev.summary}
                    </span>
                    <span style={{ fontSize: '0.68rem', color: UI_THEME.textMuted }}>
                      {ev.module} · {ev.action} · {ev.timestamp}
                    </span>
                  </div>
                  <StatusPill
                    text={`${ev.status}${ev.traceId ? ` · ${ev.traceId}` : ''}`}
                    tone={failed ? 'danger' : 'success'}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {(typeof onOpenExecutiveView === 'function' ||
        typeof onStartStripeUpgrade === 'function' ||
        (typeof onOpenStripePortal === 'function' && billingInfo?.planId)) && (
        <section
          aria-label="Acciones secundarias"
          style={{
            ...cardStyle,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '14px 18px'
          }}
        >
          <span style={{ fontSize: '0.76rem', color: UI_THEME.textSecondary }}>
            Informes ejecutivos y gestión de suscripción
          </span>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {typeof onOpenExecutiveView === 'function' && (
              <button type="button" onClick={onOpenExecutiveView} style={secondaryBtnStyle(false)}>
                Vista ejecutiva
              </button>
            )}

            {typeof onStartStripeUpgrade === 'function' && (
              <button
                type="button"
                disabled={isBillingLoading}
                onClick={() => onStartStripeUpgrade('PROFESSIONAL_649')}
                style={primaryBtnStyle(isBillingLoading)}
              >
                {isBillingLoading ? 'Facturación...' : 'Mejorar plan'}
              </button>
            )}

            {typeof onOpenStripePortal === 'function' && billingInfo?.planId && (
              <button
                type="button"
                disabled={isBillingLoading}
                onClick={onOpenStripePortal}
                style={secondaryBtnStyle(isBillingLoading)}
              >
                Portal facturación
              </button>
            )}
          </div>
        </section>
      )}

      {renderedPortfolioSlot}
    </div>
  );
}