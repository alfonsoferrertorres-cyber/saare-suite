// saare-console/src/context/ConsoleContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  CONSOLE_ROUTES,
  ROUTE_LIST,
  resolveRouteByPath,
  normalizeRole,
  canPerformAction,
  normalizeNodeStatus,
  EXECUTION_STATUS,
  ROLES
} from '../domain/contracts';
import { apiService } from '../services/apiService';

const ConsoleContext = createContext(null);

const TENANT_STORAGE_KEYS = ['saare_tenant_domain', 'saare_tenant'];
const TOKEN_STORAGE_KEYS = ['saare_token', 'saare_auth_token'];
const EXTRA_SESSION_KEYS = ['saare_api_key', 'saare_plan_id', 'saare_session', 'saare_consent_accepted'];
const USER_STORAGE_KEY = 'saare_user_email';
const ROLE_STORAGE_KEY = 'saare_user_role';

export function normalizeConsoleTenantId(id = '') {
  return String(id || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .slice(0, 32);
}

function sanitizeTokenString(raw = '') {
  const clean = String(raw || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (!clean || clean.toLowerCase() === 'null' || clean.toLowerCase() === 'undefined') {
    return '';
  }
  return clean;
}

function readStoredValue(keys = [], { isToken = false } = {}) {
  if (typeof window === 'undefined') return '';
  for (const key of keys) {
    try {
      const sessionVal = window.sessionStorage?.getItem(key) || '';
      const cleanSession = isToken ? sanitizeTokenString(sessionVal) : sessionVal.trim();
      if (cleanSession) return cleanSession;

      const localVal = window.localStorage?.getItem(key) || '';
      const cleanLocal = isToken ? sanitizeTokenString(localVal) : localVal.trim();
      if (cleanLocal) return cleanLocal;
    } catch {
      // Ignorar restricciones de almacenamiento del navegador
    }
  }
  return '';
}

function writeStoredValue(keys = [], value = '') {
  if (typeof window === 'undefined') return;
  const clean = String(value || '').trim();
  for (const key of keys) {
    try {
      if (clean) {
        window.localStorage?.setItem(key, clean);
        window.sessionStorage?.setItem(key, clean);
      } else {
        window.localStorage?.removeItem(key);
        window.sessionStorage?.removeItem(key);
      }
    } catch {
      // Ignorar restricciones de almacenamiento del navegador
    }
  }
}

function syncApiTenant(tenant = '') {
  const clean = normalizeConsoleTenantId(tenant);
  if (typeof apiService?.setTenant === 'function') {
    apiService.setTenant(clean);
  } else if (typeof apiService?.setActiveTenant === 'function') {
    apiService.setActiveTenant(clean);
  }
}

function readInitialSession() {
  const rawTenant = readStoredValue(TENANT_STORAGE_KEYS);
  const rawToken = readStoredValue(TOKEN_STORAGE_KEYS, { isToken: true });
  const rawEmail = readStoredValue([USER_STORAGE_KEY]);
  const rawRole = readStoredValue([ROLE_STORAGE_KEY]);

  const currentUser = apiService?.getCurrentUser?.() || {};
  const finalTenant = normalizeConsoleTenantId(rawTenant || currentUser.tenantId || '');
  const finalUser = String(rawEmail || currentUser.email || '').trim().toLowerCase();
  const hasSessionToken = Boolean(rawToken);

  const detectedRole =
    rawRole ||
    currentUser.role ||
    (hasSessionToken && finalTenant ? ROLES.TENANT_ADMIN : ROLES.READ_ONLY);

  return {
    tenantId: finalTenant,
    userEmail: finalUser,
    role: normalizeRole(detectedRole),
    hasSessionToken
  };
}

function getInitialRoute() {
  if (typeof window === 'undefined') return CONSOLE_ROUTES.OVERVIEW;
  return resolveRouteByPath(window.location?.pathname || '');
}

export function ConsoleProvider({ children, initialTenant = '', initialRole = '' }) {
  const initialSession = useMemo(() => readInitialSession(), []);
  const startTenant = normalizeConsoleTenantId(initialTenant || initialSession.tenantId || '');

  const [tenantId, setTenantId] = useState(() => {
    syncApiTenant(startTenant);
    return startTenant;
  });
  const [userEmail, setUserEmailState] = useState(() => initialSession.userEmail || '');
  const [role, setRoleState] = useState(() =>
    initialRole ? normalizeRole(initialRole) : initialSession.role
  );
  const [hasSessionToken, setHasSessionToken] = useState(() => initialSession.hasSessionToken);

  const [activeRoute, setActiveRoute] = useState(() => getInitialRoute());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [routeMode, setRouteModeState] = useState(() =>
    apiService?.getRouteMode ? apiService.getRouteMode() : 'CLOUD_EDGE'
  );
  const [nodeStatus, setNodeStatus] = useState(() =>
    normalizeNodeStatus({ status: 'NO_DISPONIBLE' }, startTenant)
  );
  const [loadingNode, setLoadingNode] = useState(false);

  const [lastVerification, setLastVerification] = useState({
    status: EXECUTION_STATUS.NOT_RUN,
    verified: false,
    traceId: '',
    payloadDigest: '',
    verifiedAt: '',
    error: ''
  });

  const [activityLog, setActivityLog] = useState([]);

  const activeTenantRef = useRef(startTenant);
  const nodeRequestSeqRef = useRef(0);

  useEffect(() => {
    activeTenantRef.current = tenantId;
    syncApiTenant(tenantId);
  }, [tenantId]);

  useEffect(() => {
    const normalizedPropTenant = normalizeConsoleTenantId(initialTenant || '');
    if (normalizedPropTenant && normalizedPropTenant !== activeTenantRef.current) {
      nodeRequestSeqRef.current += 1;
      activeTenantRef.current = normalizedPropTenant;
      setTenantId(normalizedPropTenant);
      writeStoredValue(TENANT_STORAGE_KEYS, normalizedPropTenant);
      syncApiTenant(normalizedPropTenant);
    }
  }, [initialTenant]);

  useEffect(() => {
    if (initialRole) {
      const norm = normalizeRole(initialRole);
      setRoleState(norm);
      writeStoredValue([ROLE_STORAGE_KEY], norm);
    }
  }, [initialRole]);

  const syncSessionTokenState = useCallback(() => {
    const token = readStoredValue(TOKEN_STORAGE_KEYS, { isToken: true });
    const present = Boolean(token);
    setHasSessionToken(present);
    return present;
  }, []);

  const setUserEmail = useCallback((nextEmail = '') => {
    const clean = String(nextEmail || '').trim().toLowerCase();
    setUserEmailState(clean);
    writeStoredValue([USER_STORAGE_KEY], clean);
  }, []);

  const setRole = useCallback((nextRole = '') => {
    const normalized = normalizeRole(nextRole);
    setRoleState(normalized);
    writeStoredValue([ROLE_STORAGE_KEY], nextRole ? normalized : '');
  }, []);

  const pushActivity = useCallback((entry = {}) => {
    const item = {
      id: entry.id || `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: entry.timestamp || new Date().toISOString(),
      module: entry.module || 'SYSTEM',
      action: entry.action || 'OPERATION',
      status: entry.status || EXECUTION_STATUS.PENDING,
      traceId: entry.traceId || '',
      summary: entry.summary || ''
    };
    setActivityLog((prev) => [item, ...prev].slice(0, 50));
  }, []);

  const clearActivityLog = useCallback(() => {
    setActivityLog([]);
  }, []);

  const clearSession = useCallback(
    (reason = 'Sesión cerrada.') => {
      nodeRequestSeqRef.current += 1;
      writeStoredValue(TOKEN_STORAGE_KEYS, '');
      writeStoredValue(TENANT_STORAGE_KEYS, '');
      writeStoredValue([USER_STORAGE_KEY], '');
      writeStoredValue([ROLE_STORAGE_KEY], '');
      writeStoredValue(EXTRA_SESSION_KEYS, '');
      syncApiTenant('');

      setHasSessionToken(false);
      setTenantId('');
      activeTenantRef.current = '';
      setUserEmailState('');
      setRoleState(ROLES.READ_ONLY);
      setNodeStatus(normalizeNodeStatus({ status: 'NO_DISPONIBLE' }, ''));
      setLastVerification({
        status: EXECUTION_STATUS.NOT_RUN,
        verified: false,
        traceId: '',
        payloadDigest: '',
        verifiedAt: '',
        error: ''
      });

      pushActivity({
        module: 'SESSION',
        action: 'CLEAR_SESSION',
        status: EXECUTION_STATUS.VERIFIED,
        summary: reason
      });
    },
    [pushActivity]
  );

  const applySession = useCallback(
    (session = {}) => {
      const cleanToken = sanitizeTokenString(session.token || '');
      const cleanTenant = normalizeConsoleTenantId(session.tenantId || session.tenantName || '');
      const cleanEmail = String(session.email || '').trim().toLowerCase();
      const normRole = session.role ? normalizeRole(session.role) : ROLES.TENANT_ADMIN;

      if (cleanToken) writeStoredValue(TOKEN_STORAGE_KEYS, cleanToken);
      if (cleanTenant) writeStoredValue(TENANT_STORAGE_KEYS, cleanTenant);
      if (cleanEmail) writeStoredValue([USER_STORAGE_KEY], cleanEmail);
      if (session.role) writeStoredValue([ROLE_STORAGE_KEY], normRole);
      if (session.apiKey) writeStoredValue(['saare_api_key'], session.apiKey);
      if (session.planId || session.plan) {
        writeStoredValue(['saare_plan_id'], session.planId || session.plan);
      }

      nodeRequestSeqRef.current += 1;
      activeTenantRef.current = cleanTenant;
      syncApiTenant(cleanTenant);

      setHasSessionToken(Boolean(cleanToken));
      setTenantId(cleanTenant);
      setUserEmailState(cleanEmail);
      setRoleState(normRole);

      pushActivity({
        module: 'SESSION',
        action: 'ACTIVATE_SESSION',
        status: EXECUTION_STATUS.VERIFIED,
        summary: `Sesión activa para [${cleanTenant || 'SIN_TENANT'}] (${normRole}).`
      });
    },
    [pushActivity]
  );

  const navigateTo = useCallback((routeOrPath) => {
    const target =
      typeof routeOrPath === 'string'
        ? resolveRouteByPath(routeOrPath)
        : ROUTE_LIST.find((r) => r.id === routeOrPath?.id || r.path === routeOrPath?.path) ||
          CONSOLE_ROUTES.OVERVIEW;

    setActiveRoute(target);
    setMobileNavOpen(false);

    if (typeof window !== 'undefined' && window.history?.pushState) {
      try {
        const currentPath = window.location.pathname;
        const search = window.location.search || '';
        if (currentPath !== target.path) {
          window.history.pushState({ routeId: target.id }, '', `${target.path}${search}`);
        }
      } catch {
        // Ignorar si el historial no permite pushState
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPopState = () => {
      setActiveRoute(resolveRouteByPath(window.location?.pathname || ''));
      setMobileNavOpen(false);
      syncSessionTokenState();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [syncSessionTokenState]);

  const selectTenant = useCallback(
    (nextTenantId) => {
      const clean = normalizeConsoleTenantId(nextTenantId);
      const hasToken = syncSessionTokenState();

      if (clean === activeTenantRef.current) {
        syncApiTenant(clean);
        return;
      }

      nodeRequestSeqRef.current += 1;
      activeTenantRef.current = clean;
      syncApiTenant(clean);
      setTenantId(clean);
      writeStoredValue(TENANT_STORAGE_KEYS, clean);

      const storedExplicitRole = readStoredValue([ROLE_STORAGE_KEY]);
      if (!storedExplicitRole) {
        if (clean && hasToken && role === ROLES.READ_ONLY) {
          setRoleState(ROLES.TENANT_ADMIN);
        } else if (!clean && !hasToken) {
          setRoleState(ROLES.READ_ONLY);
        }
      }

      setNodeStatus(normalizeNodeStatus({ status: 'NO_DISPONIBLE' }, clean));
      setLastVerification({
        status: EXECUTION_STATUS.NOT_RUN,
        verified: false,
        traceId: '',
        payloadDigest: '',
        verifiedAt: '',
        error: ''
      });

      pushActivity({
        module: 'CONTEXT',
        action: 'SWITCH_TENANT',
        status: EXECUTION_STATUS.VERIFIED,
        summary: clean ? `Contexto cambiado a tenant [${clean}].` : 'Contexto de tenant limpiado.'
      });
    },
    [role, pushActivity, syncSessionTokenState]
  );

  const changeRouteMode = useCallback(
    async (targetMode) => {
      if (!apiService?.setRouteMode) {
        setRouteModeState(targetMode);
        return { mode: targetMode };
      }
      try {
        const res = await apiService.setRouteMode(targetMode);
        const applied = res?.mode || targetMode;
        setRouteModeState(applied);
        pushActivity({
          module: 'RUNTIME',
          action: 'SET_ROUTE_MODE',
          status: EXECUTION_STATUS.VERIFIED,
          summary: `Ruta activa establecida en ${applied}.`
        });
        return res;
      } catch (err) {
        pushActivity({
          module: 'RUNTIME',
          action: 'SET_ROUTE_MODE',
          status: EXECUTION_STATUS.FAILED,
          summary: err?.message || `No se pudo cambiar la ruta a ${targetMode}.`
        });
        throw err;
      }
    },
    [pushActivity]
  );

  const refreshNodeStatus = useCallback(async () => {
    const reqTenant = normalizeConsoleTenantId(activeTenantRef.current || tenantId || '');
    const seq = ++nodeRequestSeqRef.current;
    syncSessionTokenState();
    syncApiTenant(reqTenant);
    setLoadingNode(true);

    try {
      const rawStatus = apiService?.getNodeStatus
        ? await apiService.getNodeStatus(reqTenant)
        : {};
      if (seq !== nodeRequestSeqRef.current || reqTenant !== activeTenantRef.current) {
        return null;
      }
      if (rawStatus?.unauthorized || rawStatus?.status === 401) {
        setHasSessionToken(false);
        pushActivity({
          module: 'SESSION',
          action: 'UNAUTHORIZED_401',
          status: EXECUTION_STATUS.FAILED,
          summary: 'Sesión no autorizada o expirada al consultar el estado del nodo (HTTP 401).'
        });
      }
      const normalized = normalizeNodeStatus(rawStatus, reqTenant);
      setNodeStatus(normalized);
      return normalized;
    } catch (err) {
      if (seq !== nodeRequestSeqRef.current || reqTenant !== activeTenantRef.current) {
        return null;
      }
      const failed = normalizeNodeStatus({ status: 'NO_DISPONIBLE', healthy: false }, reqTenant);
      setNodeStatus(failed);
      pushActivity({
        module: 'OVERVIEW',
        action: 'REFRESH_NODE_STATUS',
        status: EXECUTION_STATUS.FAILED,
        summary: err?.message || 'Error consultando estado del nodo.'
      });
      return failed;
    } finally {
      if (seq === nodeRequestSeqRef.current) {
        setLoadingNode(false);
      }
    }
  }, [tenantId, pushActivity, syncSessionTokenState]);

  useEffect(() => {
    refreshNodeStatus();
  }, [refreshNodeStatus]);

  const can = useCallback((action) => canPerformAction(role, action), [role]);

  const sessionSummary = useMemo(() => {
    const hasTenant = Boolean(tenantId);
    const hasUser = Boolean(userEmail);
    const isConfigured = hasTenant && (hasSessionToken || hasUser);
    return {
      hasTenant,
      hasUser,
      hasSessionToken,
      isConfigured
    };
  }, [tenantId, userEmail, hasSessionToken]);

  const value = useMemo(
    () => ({
      tenantId,
      userEmail,
      role,
      hasSessionToken,
      sessionSummary,
      setUserEmail,
      setRole,
      selectTenant,
      applySession,
      syncSessionTokenState,
      clearSession,
      can,
      routes: CONSOLE_ROUTES,
      routeList: ROUTE_LIST,
      activeRoute,
      navigateTo,
      mobileNavOpen,
      setMobileNavOpen,
      routeMode,
      changeRouteMode,
      nodeStatus,
      loadingNode,
      refreshNodeStatus,
      lastVerification,
      setLastVerification,
      activityLog,
      pushActivity,
      clearActivityLog
    }),
    [
      tenantId,
      userEmail,
      role,
      hasSessionToken,
      sessionSummary,
      setUserEmail,
      setRole,
      selectTenant,
      applySession,
      syncSessionTokenState,
      clearSession,
      can,
      activeRoute,
      navigateTo,
      mobileNavOpen,
      routeMode,
      changeRouteMode,
      nodeStatus,
      loadingNode,
      refreshNodeStatus,
      lastVerification,
      activityLog,
      pushActivity,
      clearActivityLog
    ]
  );

  return <ConsoleContext.Provider value={value}>{children}</ConsoleContext.Provider>;
}

export function useConsole() {
  const ctx = useContext(ConsoleContext);
  if (!ctx) {
    throw new Error('useConsole debe utilizarse dentro de un ConsoleProvider.');
  }
  return ctx;
}

export default ConsoleContext;