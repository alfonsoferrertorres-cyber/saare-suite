import React, { useState, useEffect } from 'react';
import { useConsole } from '../config/context/ConsoleContext';
import { EXECUTION_STATUS } from '../config/types/contracts';
import { getSanitizationMode, setSanitizationMode } from '../services/api/apiService';
import defaultSaareLogo from '../assets/logo-saare.jpg';

const SHELL_PALETTE = {
  pageBg: '#E4E2DC',
  panelBg: '#F6F6F5',
  insetBg: '#FFFFFF',
  hoverBg: '#ECEAE4',
  activeBg: '#4A5258',
  activeText: '#F6F6F5',
  textPrimary: '#1A1D20',
  textSecondary: '#4A5258',
  textMuted: '#5C646B',
  border: '#B5B7B9',
  borderSubtle: '#C8CCD1',
  charcoal: '#1A1D20',
  slate: '#4A5258',
  allowBg: '#DCE3DF',
  allowText: '#1F3A2D',
  allowBorder: '#7C9487',
  denyBg: '#E7D8D6',
  denyText: '#5C231E',
  denyBorder: '#B88984',
  linkBg: '#DCE8E6',
  linkText: '#134E4A',
  linkBorder: '#6BA39E'
};

const ROLE_LABELS = {
  PLATFORM_ADMIN: 'Platform Admin',
  CISO_ADMIN: 'CISO Admin',
  CISO_SECOPS_LEVEL_3: 'SecOps L3',
  TENANT_ADMIN: 'Tenant Admin',
  DPO_GRC_LEVEL_2: 'DPO / GRC L2',
  BOARD_EXECUTIVE_LEVEL_1: 'Executive L1',
  OPERATIONAL_AGENT_USER: 'Operational Agent',
  READ_ONLY: 'Read Only'
};

const ROUTE_ALIASES = {
  overview: ['overview', 'summary', 'dashboard'],
  evidence: ['evidence', 'evidences', 'forensics', 'vault'],
  runtime: ['runtime', 'security', 'l7', 'secops'],
  governance: ['governance', 'compliance', 'grc', 'matrix']
};

function toSafeText(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    if (typeof value.name === 'string' && value.name.trim()) return value.name;
    if (typeof value.label === 'string' && value.label.trim()) return value.label;
    if (typeof value.title === 'string' && value.title.trim()) return value.title;
    if (typeof value.id === 'string' && value.id.trim()) return value.id;
    try {
      return JSON.stringify(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function normalizeTenantCode(rawValue = '') {
  return toSafeText(rawValue)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, 32);
}

function isValidTenantIdentifier(rawValue = '') {
  const raw = toSafeText(rawValue).trim();
  if (!raw || raw.length < 2 || raw.includes('@')) return false;
  return normalizeTenantCode(raw).length >= 2;
}

function formatRoleLabel(role) {
  const clean = toSafeText(role).trim();
  if (!clean) return 'Sin rol';
  return ROLE_LABELS[clean] || clean.replace(/_/g, ' ');
}

function resolveRouteTarget(route, routeList = [], fallbackNavigate) {
  if (route && typeof route === 'object') {
    return route.id || route.path || route;
  }

  const raw = String(route || '').trim();
  if (!raw) return route;

  const cleanSlug = raw.replace(/^\/+/, '').toLowerCase();
  const candidates = new Set([cleanSlug]);

  for (const [key, aliases] of Object.entries(ROUTE_ALIASES)) {
    if (key === cleanSlug || aliases.includes(cleanSlug)) {
      candidates.add(key);
      aliases.forEach((a) => candidates.add(a));
    }
  }

  const matched = routeList.find((item) => {
    const itemId = String(item?.id || '').replace(/^\/+/, '').toLowerCase();
    const itemPath = String(item?.path || '').replace(/^\/+/, '').toLowerCase();
    return candidates.has(itemId) || candidates.has(itemPath);
  });

  if (matched) {
    return matched.raw ?? matched.id ?? matched.path;
  }

  if (typeof fallbackNavigate === 'function') {
    return raw;
  }

  return raw;
}

export default function ConsoleShell({
  sanitizationMode,
  onChangeSanitizationMode,
  children,
  detailPanel = null,
  onLinkNode,
  onLogout,
  onNavigate = null,
  onNavigateTab = null,
  headerActions = null,
  logoSrc = defaultSaareLogo,
  deployNodeActions = [],
  showDeployHubModal = false,
  onCloseDeployHub = null
}) {
  const {
    tenantId,
    userEmail,
    role,
    sessionSummary,
    routeList,
    activeRoute,
    navigateTo,
    mobileNavOpen,
    setMobileNavOpen,
    routeMode,
    changeRouteMode,
    nodeStatus,
    loadingNode,
    refreshNodeStatus,
    activityLog,
    clearActivityLog
  } = useConsole();

  const safeTenantId = isValidTenantIdentifier(tenantId) ? normalizeTenantCode(tenantId) : '';
  const safeUserEmail = toSafeText(userEmail).trim();
  const safeRole = toSafeText(role).trim();

  const [routeBusy, setRouteBusy] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  useEffect(() => {
    setLogoLoadFailed(false);
  }, [logoSrc]);

  const safeRouteList = Array.isArray(routeList)
    ? routeList.map((r, idx) => ({
        raw: r,
        id: toSafeText(r?.id, `route-${idx}`),
        label: toSafeText(r?.label ?? r?.name ?? r?.id, `Módulo ${idx + 1}`),
        description: toSafeText(r?.description, ''),
        path: toSafeText(r?.path, '/overview')
      }))
    : [];

  const handleNavigate = (route) => {
    if (typeof setMobileNavOpen === 'function') {
      setMobileNavOpen(false);
    }
    const target = resolveRouteTarget(route, safeRouteList, navigateTo || onNavigateTab || onNavigate);
    if (typeof navigateTo === 'function') {
      navigateTo(target);
      return;
    }
    if (typeof onNavigateTab === 'function') {
      onNavigateTab(target);
      return;
    }
    if (typeof onNavigate === 'function') {
      onNavigate(target);
    }
  };

  const handleSwitchRouteMode = async (nextMode) => {
    if (routeBusy || nextMode === routeMode) return;
    setRouteBusy(true);
    setRouteError('');
    try {
      if (typeof changeRouteMode === 'function') {
        await changeRouteMode(nextMode);
      }
    } catch (err) {
      setRouteError(toSafeText(err?.message, `No se pudo activar ${nextMode}.`));
    } finally {
      setRouteBusy(false);
    }
  };

  const handleLogoutClick = () => {
    if (typeof setMobileNavOpen === 'function') {
      setMobileNavOpen(false);
    }
    if (typeof onLogout === 'function') {
      onLogout();
    }
  };

  const safeActiveRoute = activeRoute
    ? {
        id: toSafeText(activeRoute.id, ''),
        label: toSafeText(activeRoute.label ?? activeRoute.name ?? activeRoute.id, 'Consola'),
        description: toSafeText(activeRoute.description, ''),
        path: toSafeText(activeRoute.path, '/overview')
      }
    : {
        id: 'overview',
        label: 'Resumen',
        description: '',
        path: '/overview'
      };

  const isRuntimeOk = Boolean(nodeStatus?.healthy);
  const nodeStatusLabel = toSafeText(nodeStatus?.status, 'NO_DISPONIBLE');
  const pepModeLabel = toSafeText(nodeStatus?.mode, 'FAIL-CLOSED');
  const showShellActivityLog =
    safeActiveRoute.id !== 'overview' && Array.isArray(activityLog) && activityLog.length > 0;
  const isReadOnlyRole = !safeRole || safeRole === 'READ_ONLY';

  return (
    <div
      style={{
        minHeight: '100vh',
        background: SHELL_PALETTE.pageBg,
        color: SHELL_PALETTE.textPrimary,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      }}
    >
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          background: SHELL_PALETTE.panelBg,
          borderBottom: `1px solid ${SHELL_PALETTE.border}`,
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            aria-label="Alternar menú de navegación"
            aria-expanded={Boolean(mobileNavOpen)}
            onClick={() => typeof setMobileNavOpen === 'function' && setMobileNavOpen((prev) => !prev)}
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              background: SHELL_PALETTE.insetBg,
              color: SHELL_PALETTE.textPrimary,
              border: `1px solid ${SHELL_PALETTE.border}`,
              fontSize: '0.75rem',
              fontWeight: '700',
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            {mobileNavOpen ? 'Cerrar menú' : 'Menú'}
          </button>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: '0.88rem',
                  fontWeight: '800',
                  letterSpacing: '0.04em',
                  color: SHELL_PALETTE.textPrimary
                }}
              >
                S.A.A.R.E. CONSOLE
              </span>
              <span
                style={{
                  fontSize: '0.68rem',
                  fontWeight: '800',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  whiteSpace: 'nowrap',
                  background: isRuntimeOk ? SHELL_PALETTE.allowBg : SHELL_PALETTE.denyBg,
                  color: isRuntimeOk ? SHELL_PALETTE.allowText : SHELL_PALETTE.denyText,
                  border: `1px solid ${
                    isRuntimeOk ? SHELL_PALETTE.allowBorder : SHELL_PALETTE.denyBorder
                  }`
                }}
              >
                {nodeStatusLabel}
              </span>
              <span
                title={safeRole || 'SIN_ROL'}
                aria-label={`Rol activo: ${formatRoleLabel(safeRole)}`}
                style={{
                  fontSize: '0.68rem',
                  fontWeight: '700',
                  padding: '2px 8px',
                  borderRadius: '999px',
                  whiteSpace: 'nowrap',
                  background: isReadOnlyRole ? SHELL_PALETTE.pageBg : '#D8DEE3',
                  color: SHELL_PALETTE.textPrimary,
                  border: `1px solid ${SHELL_PALETTE.border}`
                }}
              >
                Rol: {formatRoleLabel(safeRole)}
              </span>
            </div>
            <div style={{ fontSize: '0.72rem', color: SHELL_PALETTE.textSecondary }}>
              {safeActiveRoute.label} · Modo PEP: {pepModeLabel}
              {safeTenantId ? ` · Tenant: ${safeTenantId}` : ''}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div
            role="group"
            aria-label="Modo de ruta"
            style={{
              display: 'inline-flex',
              borderRadius: '6px',
              overflow: 'hidden',
              border: `1px solid ${SHELL_PALETTE.border}`
            }}
          >
            <button
              type="button"
              aria-pressed={routeMode === 'CLOUD_EDGE'}
              disabled={routeBusy}
              onClick={() => handleSwitchRouteMode('CLOUD_EDGE')}
              style={{
                padding: '6px 10px',
                fontSize: '0.72rem',
                fontWeight: '700',
                cursor: routeBusy ? 'wait' : 'pointer',
                border: 'none',
                whiteSpace: 'nowrap',
                background:
                  routeMode === 'CLOUD_EDGE' ? SHELL_PALETTE.activeBg : SHELL_PALETTE.insetBg,
                color:
                  routeMode === 'CLOUD_EDGE' ? SHELL_PALETTE.activeText : SHELL_PALETTE.textSecondary
              }}
            >
              Cloud Edge
            </button>
            <button
              type="button"
              aria-pressed={routeMode === 'LOCAL_SIDECAR'}
              disabled={routeBusy}
              onClick={() => handleSwitchRouteMode('LOCAL_SIDECAR')}
              style={{
                padding: '6px 10px',
                fontSize: '0.72rem',
                fontWeight: '700',
                cursor: routeBusy ? 'wait' : 'pointer',
                border: 'none',
                borderLeft: `1px solid ${SHELL_PALETTE.border}`,
                whiteSpace: 'nowrap',
                background:
                  routeMode === 'LOCAL_SIDECAR' ? SHELL_PALETTE.activeBg : SHELL_PALETTE.insetBg,
                color:
                  routeMode === 'LOCAL_SIDECAR'
                    ? SHELL_PALETTE.activeText
                    : SHELL_PALETTE.textSecondary
              }}
            >
              Local Sidecar
            </button>
          </div>

          <button
            type="button"
            disabled={loadingNode}
            onClick={() => typeof refreshNodeStatus === 'function' && refreshNodeStatus()}
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              background: SHELL_PALETTE.insetBg,
              color: SHELL_PALETTE.textPrimary,
              border: `1px solid ${SHELL_PALETTE.border}`,
              fontSize: '0.72rem',
              fontWeight: '700',
              cursor: loadingNode ? 'wait' : 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            {loadingNode ? 'Comprobando...' : 'Refrescar estado'}
          </button>

          {typeof onLinkNode === 'function' && (
            <button
              type="button"
              onClick={onLinkNode}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                background: SHELL_PALETTE.linkBg,
                color: SHELL_PALETTE.linkText,
                border: `1px solid ${SHELL_PALETTE.linkBorder}`,
                fontSize: '0.72rem',
                fontWeight: '700',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              Vincular Nodo L7
            </button>
          )}

          {headerActions}

          {typeof onLogout === 'function' && (
            <button
              type="button"
              onClick={handleLogoutClick}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                background: SHELL_PALETTE.denyBg,
                color: SHELL_PALETTE.denyText,
                border: `1px solid ${SHELL_PALETTE.denyBorder}`,
                fontSize: '0.72rem',
                fontWeight: '700',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              Salir
            </button>
          )}
        </div>
      </header>

      {routeError && (
        <div
          role="alert"
          style={{
            background: SHELL_PALETTE.denyBg,
            color: SHELL_PALETTE.denyText,
            padding: '8px 16px',
            fontSize: '0.75rem',
            fontWeight: '600',
            borderBottom: `1px solid ${SHELL_PALETTE.denyBorder}`
          }}
        >
          Aviso de ruta: {toSafeText(routeError)}
        </div>
      )}

      {mobileNavOpen && (
        <nav
          aria-label="Navegación móvil"
          style={{
            background: SHELL_PALETTE.panelBg,
            borderBottom: `1px solid ${SHELL_PALETTE.border}`,
            padding: '10px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px'
          }}
        >
          {safeRouteList.map((r) => {
            const active = safeActiveRoute.id === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => handleNavigate(r.raw)}
                style={{
                  textAlign: 'left',
                  padding: '9px 12px',
                  borderRadius: '6px',
                  background: active ? SHELL_PALETTE.activeBg : 'transparent',
                  color: active ? SHELL_PALETTE.activeText : SHELL_PALETTE.textPrimary,
                  border: active ? `1px solid ${SHELL_PALETTE.charcoal}` : '1px solid transparent',
                  fontSize: '0.8rem',
                  fontWeight: active ? '800' : '600',
                  cursor: 'pointer'
                }}
              >
                {r.label}
              </button>
            );
          })}
        </nav>
      )}

      <div
        style={{
          flex: 1,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'stretch',
          minWidth: 0
        }}
      >
        <aside
          aria-label="Navegación principal"
          style={{
            width: '240px',
            flexShrink: 0,
            background: SHELL_PALETTE.panelBg,
            borderRight: `1px solid ${SHELL_PALETTE.border}`,
            padding: '14px 12px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '16px'
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div
              style={{
                fontSize: '10px',
                fontWeight: '800',
                color: SHELL_PALETTE.textMuted,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                padding: '0 8px 6px'
              }}
            >
              Módulos de consola
            </div>

            {safeRouteList.map((r) => {
              const active = safeActiveRoute.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleNavigate(r.raw)}
                  style={{
                    textAlign: 'left',
                    padding: '9px 10px',
                    borderRadius: '6px',
                    background: active ? SHELL_PALETTE.activeBg : 'transparent',
                    color: active ? SHELL_PALETTE.activeText : SHELL_PALETTE.textPrimary,
                    border: active ? `1px solid ${SHELL_PALETTE.charcoal}` : '1px solid transparent',
                    fontSize: '0.78rem',
                    fontWeight: active ? '800' : '600',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                >
                  {r.label}
                </button>
              );
            })}

            {!logoLoadFailed && logoSrc && (
              <div
                style={{
                  marginTop: '14px',
                  padding: '10px',
                  borderRadius: '8px',
                  background: SHELL_PALETTE.insetBg,
                  border: `1px solid ${SHELL_PALETTE.border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                <img
                  src={logoSrc}
                  alt="S.A.A.R.E. — Motor Perimetral L7 S.L."
                  onError={() => setLogoLoadFailed(true)}
                  style={{
                    width: '100%',
                    maxWidth: '196px',
                    height: 'auto',
                    maxHeight: '110px',
                    objectFit: 'contain',
                    borderRadius: '4px',
                    display: 'block'
                  }}
                />
              </div>
            )}
          </div>

          <div
            style={{
              padding: '10px',
              borderRadius: '8px',
              background: SHELL_PALETTE.insetBg,
              border: `1px solid ${SHELL_PALETTE.border}`,
              fontSize: '0.72rem',
              color: SHELL_PALETTE.textSecondary,
              display: 'flex',
              flexDirection: 'column',
              gap: '5px'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span style={{ color: SHELL_PALETTE.textPrimary, fontWeight: '700' }}>Sesión</span>
              <span
                style={{
                  fontSize: '0.65rem',
                  fontWeight: '700',
                  padding: '1px 6px',
                  borderRadius: '999px',
                  background: sessionSummary?.isConfigured ? SHELL_PALETTE.allowBg : '#ECE4CF',
                  color: sessionSummary?.isConfigured ? SHELL_PALETTE.allowText : '#574313',
                  border: `1px solid ${sessionSummary?.isConfigured ? '#8CA397' : '#C7B27B'}`
                }}
              >
                {sessionSummary?.isConfigured ? 'Vinculada' : 'Sin configurar'}
              </span>
            </div>
            <div title={safeRole || 'SIN_ROL'}>
              <strong style={{ color: SHELL_PALETTE.textPrimary }}>Rol:</strong>{' '}
              {formatRoleLabel(safeRole)}
            </div>
            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <strong style={{ color: SHELL_PALETTE.textPrimary }}>Usuario:</strong>{' '}
              {safeUserEmail || 'No autenticado'}
            </div>
            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <strong style={{ color: SHELL_PALETTE.textPrimary }}>Tenant:</strong>{' '}
              {safeTenantId || 'Sin asignar'}
            </div>
          </div>
        </aside>

        <main
          style={{
            flex: '1 1 540px',
            minWidth: 0,
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}
        >
          <div
            style={{
              paddingBottom: '12px',
              borderBottom: `1px solid ${SHELL_PALETTE.border}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: '12px',
              flexWrap: 'wrap'
            }}
          >
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: '1.2rem',
                  fontWeight: '800',
                  color: SHELL_PALETTE.textPrimary
                }}
              >
                {safeActiveRoute.label}
              </h1>
              {safeActiveRoute.description && (
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: '0.78rem',
                    color: SHELL_PALETTE.textSecondary
                  }}
                >
                  {safeActiveRoute.description}
                </p>
              )}
            </div>
            <span
              style={{
                fontSize: '0.7rem',
                color: SHELL_PALETTE.textMuted,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
              }}
            >
              {safeActiveRoute.path || '/overview'}
            </span>
          </div>

          <div style={{ minWidth: 0 }}>{children}</div>

          {showShellActivityLog && (
            <section
              aria-label="Actividad reciente"
              style={{
                marginTop: 'auto',
                padding: '12px 14px',
                background: SHELL_PALETTE.panelBg,
                borderRadius: '8px',
                border: `1px solid ${SHELL_PALETTE.border}`
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  marginBottom: '8px'
                }}
              >
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: '800',
                    color: SHELL_PALETTE.textMuted,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em'
                  }}
                >
                  Actividad reciente
                </span>
                {typeof clearActivityLog === 'function' && (
                  <button
                    type="button"
                    onClick={clearActivityLog}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: SHELL_PALETTE.textSecondary,
                      fontSize: '0.7rem',
                      cursor: 'pointer',
                      textDecoration: 'underline'
                    }}
                  >
                    Limpiar
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {activityLog.slice(0, 5).map((item, idx) => {
                  const isFailed = item?.status === EXECUTION_STATUS.FAILED;
                  const safeSummary = toSafeText(item?.summary, '');
                  const safeStatus = toSafeText(item?.status, 'INFO');
                  const safeTraceId = toSafeText(item?.traceId, '');
                  const safeItemKey = toSafeText(item?.id, `activity-${idx}`);
                  return (
                    <div
                      key={safeItemKey}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        fontSize: '0.73rem',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        background: SHELL_PALETTE.insetBg,
                        borderLeft: `3px solid ${
                          isFailed ? SHELL_PALETTE.denyBorder : SHELL_PALETTE.slate
                        }`
                      }}
                    >
                      <span style={{ color: SHELL_PALETTE.textPrimary }}>{safeSummary}</span>
                      <span
                        style={{
                          color: SHELL_PALETTE.textSecondary,
                          whiteSpace: 'nowrap',
                          fontFamily:
                            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
                        }}
                      >
                        [{safeStatus}]{safeTraceId ? ` · trace: ${safeTraceId}` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </main>

        {detailPanel && (
          <aside
            aria-label="Detalle contextual"
            style={{
              width: '320px',
              flex: '1 1 280px',
              maxWidth: '420px',
              background: SHELL_PALETTE.panelBg,
              borderLeft: `1px solid ${SHELL_PALETTE.border}`,
              padding: '16px',
              minWidth: 0
            }}
          >
            {detailPanel}
          </aside>
        )}
      </div>
      {showDeployHubModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Despliegue Nodo L7"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(15, 23, 42, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
          onClick={() => {
            if (typeof onCloseDeployHub === 'function') onCloseDeployHub();
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '580px',
              background: SHELL_PALETTE.panelBg,
              color: SHELL_PALETTE.textPrimary,
              border: `1px solid ${SHELL_PALETTE.border}`,
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 20px 45px rgba(0, 0, 0, 0.35)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                borderBottom: `1px solid ${SHELL_PALETTE.borderSubtle}`,
                paddingBottom: '12px',
                marginBottom: '16px'
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>
                  Despliegue Nodo L7 y Descarga de Artefactos
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: SHELL_PALETTE.textSecondary }}>
                  Descarga la extension L7 (.ZIP), el sidecar Python (.ZIP) o los archivos de configuracion del tenant.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (typeof onCloseDeployHub === 'function') onCloseDeployHub();
                }}
                style={{
                  border: `1px solid ${SHELL_PALETTE.border}`,
                  background: SHELL_PALETTE.insetBg,
                  color: SHELL_PALETTE.textPrimary,
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cerrar
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {Array.isArray(deployNodeActions) && deployNodeActions.length > 0 ? (
                deployNodeActions.map((act, idx) => (
                  <button
                    key={act?.id || idx}
                    type="button"
                    onClick={() => {
                      if (typeof act?.onClick === 'function') act.onClick();
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      border: `1px solid ${SHELL_PALETTE.border}`,
                      background:
                        act?.variant === 'primary'
                          ? SHELL_PALETTE.activeBg
                          : SHELL_PALETTE.insetBg,
                      color:
                        act?.variant === 'primary'
                          ? SHELL_PALETTE.activeText
                          : SHELL_PALETTE.textPrimary,
                      borderRadius: '8px',
                      padding: '10px 14px',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    {act?.label || ('Accion ' + (idx + 1))}
                  </button>
                ))
              ) : (
                <p style={{ margin: 0, fontSize: '0.85rem', color: SHELL_PALETTE.textSecondary }}>
                  No hay acciones de despliegue configuradas para este tenant.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}