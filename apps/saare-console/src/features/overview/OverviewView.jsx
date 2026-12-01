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
  ConsultantPortfolioSlot = null
}) {
  const {
    tenantId,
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

  const loadOverviewMetrics = useCallback(async () => {
    const list = Array.isArray(evidences) ? evidences : [];
    const matchingEvidences = cleanTenant
      ? list.filter((item) => {
          const itemTenant = sanitizeTenantCode(
            item?.tenant || item?.tenantId || item?.tenant_id || ''
          );
          return itemTenant === cleanTenant;
        })
      : [];
    const fallbackCounts = computeTraceCounts(matchingEvidences);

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
        ? traces.filter((item) => {
            const itemTenant = sanitizeTenantCode(
              item?.tenant || item?.tenantId || item?.tenant_id || ''
            );
            return itemTenant === cleanTenant;
          })
        : [];

      const sourceTraces = remoteList.length > 0 ? remoteList : matchingEvidences;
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
  }, [cleanTenant, evidences]);

  useEffect(() => {
    loadOverviewMetrics();
  }, [loadOverviewMetrics]);

  const handleRefreshAll = async () => {
    const tasks = [refreshNodeStatus(), loadOverviewMetrics()];
    if (typeof onSyncVault === 'function' && cleanTenant) {
      tasks.push(onSyncVault(cleanTenant));
    }
    await Promise.all(tasks);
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
    border: `1px solid ${UI_THEME.borderStrong}`,
    fontSize: '0.75rem',
    fontWeight: '600',
    cursor: disabled ? 'not-allowed' : 'pointer',
    whiteSpace: 'nowrap'
  });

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

      {ConsultantPortfolioSlot}
    </div>
  );
}