// saare-console/src/context/ConsoleContext.jsx ÔÇö Contexto global endurecido de S.A.A.R.E. Console
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef
} from 'react';
import {
  CONSOLE_ROUTES,
  ROUTE_LIST,
  resolveRouteByPath,
  normalizeRole,
  canPerformAction,
  normalizeNodeStatus,
  EXECUTION_STATUS,
  ROLES
} from '../types/contracts';
import { apiService } from '../../services/api/apiService';

const ConsoleContext = createContext(null);

const TENANT_STORAGE_KEYS = ['saare_tenant_domain', 'saare_tenant'];
const TOKEN_STORAGE_KEYS = ['saare_token', 'saare_auth_token'];
const EXTRA_SESSION_KEYS = [
  'saare_api_key',
  'saare_plan_id',
  'saare_session',
  'saare_session_user',
  'saare_master_session',
  'saare_consent_accepted',
  'saare_email_verified',
  'saare_linked_node_payload',
  'saare_node_config',
  'SAARE_ROUTE_MODE'
];
const USER_STORAGE_KEY = 'saare_user_email';
const ROLE_STORAGE_KEY = 'saare_user_role';
const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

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

export function normalizeConsoleTenantId(id = '') {
  return toSafeText(id)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
}

function isValidConsoleTenantId(id = '') {
  const raw = toSafeText(id).trim();
  if (!raw || raw.length < 2 || raw.includes('@')) return false;
  return normalizeConsoleTenantId(raw).length >= 2;
}

function deriveTenantFromEmail(email = '') {
  const clean = toSafeText(email).trim().toLowerCase();
  if (!clean.includes('@')) return '';
  const localPart = clean.split('@')[0].replace(/[^a-z0-9]+/gi, '_');
  const candidate = normalizeConsoleTenantId(`T_${localPart}`);
  return isValidConsoleTenantId(candidate) ? candidate : '';
}

function sanitizeTokenString(raw = '') {
  const clean = toSafeText(raw)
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

function isExplicitLogoutFlagSet() {
  return readStoredValue([LOGGED_OUT_FLAG_KEY]) === '1';
}

function readParsedSessionStorage() {
  if (isExplicitLogoutFlagSet()) return {};
  const raw = readStoredValue(['saare_session']);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function patchStoredSessionObject(patch = {}) {
  if (typeof window === 'undefined' || isExplicitLogoutFlagSet()) return;
  const current = readParsedSessionStorage();
  if (!current || Object.keys(current).length === 0) return;
  const next = { ...current, ...patch };
  try {
    const serialized = JSON.stringify(next);
    window.localStorage?.setItem('saare_session', serialized);
    window.sessionStorage?.setItem('saare_session', serialized);
  } catch {
    // Ignorar restricciones de almacenamiento del navegador
  }
}

function writeStoredValue(keys = [], value = '') {
  if (typeof window === 'undefined') return;
  const clean = toSafeText(value).trim();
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
  const clean = isValidConsoleTenantId(tenant) ? normalizeConsoleTenantId(tenant) : '';
  if (typeof apiService?.setTenant === 'function') {
    apiService.setTenant(clean);
  } else if (typeof apiService?.setActiveTenant === 'function') {
    apiService.setActiveTenant(clean);
  }
}

function dispatchBridgeCommand(type, payload = {}) {
  if (typeof window === 'undefined') return;
  const msg = {
    source: 'SAARE_CONSOLE_WEB',
    type,
    payload
  };
  try {
    window.postMessage(msg, window.location.origin);
  } catch {
    // Ignorar errores de postMessage
  }
  try {
    window.dispatchEvent(new CustomEvent('saare:console:bridge', { detail: msg }));
  } catch {
    // Ignorar errores de evento personalizado
  }
}

function readInitialSession() {
  if (isExplicitLogoutFlagSet()) {
    return {
      tenantId: '',
      userEmail: '',
      role: ROLES.READ_ONLY,
      hasSessionToken: false
    };
  }

  const storedSession = readParsedSessionStorage();
  const rawTenant =
    readStoredValue(TENANT_STORAGE_KEYS) ||
    toSafeText(storedSession.tenantId || storedSession.tenant || '');
  const rawToken =
    readStoredValue(TOKEN_STORAGE_KEYS, { isToken: true }) ||
    sanitizeTokenString(storedSession.token || '');
  const rawEmail =
    readStoredValue([USER_STORAGE_KEY]) || toSafeText(storedSession.email || '');
  const rawRole =
    readStoredValue([ROLE_STORAGE_KEY]) || toSafeText(storedSession.role || '');

  const hasSessionToken = Boolean(rawToken);
  const currentUser = hasSessionToken ? apiService?.getCurrentUser?.() || {} : {};
  const finalUser = toSafeText(rawEmail || (hasSessionToken ? currentUser.email : ''))
    .trim()
    .toLowerCase();

  const candidateTenant =
    rawTenant ||
    (hasSessionToken ? currentUser.tenantId : '') ||
    (finalUser ? deriveTenantFromEmail(finalUser) : '');
  const finalTenant = isValidConsoleTenantId(candidateTenant)
    ? normalizeConsoleTenantId(candidateTenant)
    : '';

  const detectedRole =
    rawRole ||
    (hasSessionToken ? currentUser.role : '') ||
    ROLES.READ_ONLY;

  return {
    tenantId: finalTenant,
    userEmail: finalUser,
    role: normalizeRole(toSafeText(detectedRole)),
    hasSessionToken
  };
}

function getInitialRoute() {
  if (typeof window === 'undefined') return CONSOLE_ROUTES.OVERVIEW;
  return resolveRouteByPath(window.location?.pathname || '');
}

export function ConsoleProvider({ children, initialTenant = '', initialRole = '' }) {
  const initialSession = useMemo(() => readInitialSession(), []);
  const explicitLogout = useMemo(() => isExplicitLogoutFlagSet(), []);
  const startTenant = explicitLogout
    ? ''
    : isValidConsoleTenantId(initialTenant)
      ? normalizeConsoleTenantId(initialTenant)
      : initialSession.tenantId || '';

  const [tenantId, setTenantId] = useState(() => {
    syncApiTenant(startTenant);
    return startTenant;
  });
  const [userEmail, setUserEmailState] = useState(() =>
    explicitLogout ? '' : initialSession.userEmail || ''
  );
  const [role, setRoleState] = useState(() => {
    if (explicitLogout) return ROLES.READ_ONLY;
    return initialRole ? normalizeRole(toSafeText(initialRole)) : initialSession.role;
  });
  const [hasSessionToken, setHasSessionToken] = useState(() =>
    explicitLogout ? false : initialSession.hasSessionToken
  );

  const [activeRoute, setActiveRoute] = useState(() => getInitialRoute());
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [routeMode, setRouteModeState] = useState(() =>
    explicitLogout
      ? 'CLOUD_EDGE'
      : toSafeText(apiService?.getRouteMode ? apiService.getRouteMode() : 'CLOUD_EDGE', 'CLOUD_EDGE')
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
  const [bridgeEvidenceTraces, setBridgeEvidenceTraces] = useState([]);

  const activeTenantRef = useRef(startTenant);
  const nodeRequestSeqRef = useRef(0);
  const activitySeqRef = useRef(0);

  useEffect(() => {
    activeTenantRef.current = tenantId;
    syncApiTenant(tenantId);
  }, [tenantId]);

  useEffect(() => {
    if (isExplicitLogoutFlagSet()) return;
    if (isValidConsoleTenantId(initialTenant)) {
      const normalizedPropTenant = normalizeConsoleTenantId(initialTenant);
      if (normalizedPropTenant !== activeTenantRef.current) {
        nodeRequestSeqRef.current += 1;
        activeTenantRef.current = normalizedPropTenant;
        setTenantId(normalizedPropTenant);
        writeStoredValue(TENANT_STORAGE_KEYS, normalizedPropTenant);
        patchStoredSessionObject({ tenantId: normalizedPropTenant, tenant: normalizedPropTenant });
        syncApiTenant(normalizedPropTenant);
      }
    }
  }, [initialTenant]);

  useEffect(() => {
    if (isExplicitLogoutFlagSet()) return;
    if (initialRole) {
      const norm = normalizeRole(toSafeText(initialRole));
      setRoleState(norm);
      writeStoredValue([ROLE_STORAGE_KEY], norm);
      patchStoredSessionObject({ role: norm });
    }
  }, [initialRole]);

  const syncSessionTokenState = useCallback(() => {
    if (isExplicitLogoutFlagSet()) {
      setHasSessionToken(false);
      return false;
    }
    const storedSession = readParsedSessionStorage();
    const token =
      readStoredValue(TOKEN_STORAGE_KEYS, { isToken: true }) ||
      sanitizeTokenString(storedSession.token || '');
    const present = Boolean(token);
    setHasSessionToken(present);
    return present;
  }, []);

  const setUserEmail = useCallback((nextEmail = '') => {
    const clean = toSafeText(nextEmail).trim().toLowerCase();
    setUserEmailState(clean);
    if (clean) {
      writeStoredValue([LOGGED_OUT_FLAG_KEY], '');
    }
    writeStoredValue([USER_STORAGE_KEY], clean);
    patchStoredSessionObject({ email: clean });
  }, []);

  const setRole = useCallback((nextRole = '') => {
    const raw = toSafeText(nextRole).trim();
    const normalized = raw ? normalizeRole(raw) : ROLES.READ_ONLY;
    setRoleState(normalized);
    if (raw) {
      writeStoredValue([LOGGED_OUT_FLAG_KEY], '');
    }
    writeStoredValue([ROLE_STORAGE_KEY], raw ? normalized : '');
    patchStoredSessionObject({ role: raw ? normalized : '' });
  }, []);

  const pushActivity = useCallback((entry = {}) => {
    activitySeqRef.current += 1;
    const item = {
      id: toSafeText(entry.id, `act_${Date.now()}_${activitySeqRef.current}`),
      timestamp: toSafeText(entry.timestamp, new Date().toISOString()),
      module: toSafeText(entry.module, 'SYSTEM'),
      action: toSafeText(entry.action, 'OPERATION'),
      status: toSafeText(entry.status, EXECUTION_STATUS.PENDING),
      traceId: toSafeText(entry.traceId, ''),
      summary: toSafeText(entry.summary, '')
    };
    setActivityLog((prev) => [item, ...prev].slice(0, 50));
  }, []);

  const clearActivityLog = useCallback(() => {
    setActivityLog([]);
  }, []);

  const requestEvidenceTraces = useCallback((targetTenant = '') => {
    if (isExplicitLogoutFlagSet()) return;
    const resolved = isValidConsoleTenantId(targetTenant || activeTenantRef.current || '')
      ? normalizeConsoleTenantId(targetTenant || activeTenantRef.current || '')
      : '';
    if (!resolved) return;
    dispatchBridgeCommand('SAARE_GET_EVIDENCE_TRACES', { tenantId: resolved });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleBridgeMessage = (detail) => {
      if (!detail || typeof detail !== 'object' || detail.source !== 'SAARE_L7_EXTENSION') {
        return;
      }
      if (isExplicitLogoutFlagSet()) {
        setBridgeEvidenceTraces([]);
        return;
      }

      if (detail.type === 'SAARE_BRIDGE_READY') {
        const current = isValidConsoleTenantId(activeTenantRef.current || '')
          ? normalizeConsoleTenantId(activeTenantRef.current || '')
          : '';
        if (current) {
          dispatchBridgeCommand('SAARE_GET_EVIDENCE_TRACES', { tenantId: current });
        }
        return;
      }

      if (detail.type === 'SAARE_EVIDENCE_TRACES_STATE') {
        const msgTenant = normalizeConsoleTenantId(detail.tenantId || '');
        const current = isValidConsoleTenantId(activeTenantRef.current || '')
          ? normalizeConsoleTenantId(activeTenantRef.current || '')
          : '';
        if (!current) {
          setBridgeEvidenceTraces([]);
          return;
        }
        if (msgTenant && msgTenant !== current) return;

        const list = Array.isArray(detail.traces) ? detail.traces : [];
        const scoped = list.filter((item) => {
          const itemTenant = normalizeConsoleTenantId(
            item?.tenant_id || item?.tenantId || item?.tenant || ''
          );
          return !itemTenant || itemTenant === current;
        });

        setBridgeEvidenceTraces(scoped.slice(0, 200));
      }

      if (detail.type === 'SAARE_INSPECT_PROMPT_RESULT') {
        const verdict = detail.verdict || null;
        if (verdict) {
          pushActivity({
            module: 'EXTENSION_L7',
            action: 'INSPECT_PROMPT_EX_ANTE',
            status: verdict.decision === 'DENY' ? EXECUTION_STATUS.FAILED : EXECUTION_STATUS.VERIFIED,
            traceId: toSafeText(verdict.evidence_id || verdict.trace_id || ''),
            summary: `Evaluaci├│n L7 (${verdict.verdict || verdict.decision || 'OK'}) en ${
              detail.tenantId || activeTenantRef.current || 'TENANT'
            }.`
          });
        }
        const current = isValidConsoleTenantId(activeTenantRef.current || '')
          ? normalizeConsoleTenantId(activeTenantRef.current || '')
          : '';
        if (current) {
          dispatchBridgeCommand('SAARE_GET_EVIDENCE_TRACES', { tenantId: current });
        }
      }
    };

    const onWindowMessage = (event) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      handleBridgeMessage(event.data);
    };
    const onCustomEvent = (event) => handleBridgeMessage(event?.detail);

    window.addEventListener('message', onWindowMessage);
    window.addEventListener('saare:extension:bridge', onCustomEvent);
    return () => {
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('saare:extension:bridge', onCustomEvent);
    };
  }, [pushActivity]);

  const clearSession = useCallback(
    (reason = 'Sesi├│n cerrada.') => {
      nodeRequestSeqRef.current += 1;
      writeStoredValue([LOGGED_OUT_FLAG_KEY], '1');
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
      setRouteModeState('CLOUD_EDGE');
      setNodeStatus(normalizeNodeStatus({ status: 'NO_DISPONIBLE' }, ''));
      setBridgeEvidenceTraces([]);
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
        summary: toSafeText(reason, 'Sesi├│n cerrada.')
      });
    },
    [pushActivity]
  );

  const applySession = useCallback(
    (session = {}) => {
      const cleanToken = sanitizeTokenString(session.token || '');
      const cleanEmail = toSafeText(session.email).trim().toLowerCase();
      const rawTenantCandidate =
        session.tenantId || session.tenantName || (cleanEmail ? deriveTenantFromEmail(cleanEmail) : '');
      const cleanTenant = isValidConsoleTenantId(rawTenantCandidate)
        ? normalizeConsoleTenantId(rawTenantCandidate)
        : '';
      const normRole = session.role ? normalizeRole(toSafeText(session.role)) : ROLES.TENANT_ADMIN;

      writeStoredValue([LOGGED_OUT_FLAG_KEY], '');
      if (cleanToken) writeStoredValue(TOKEN_STORAGE_KEYS, cleanToken);
      if (cleanTenant) writeStoredValue(TENANT_STORAGE_KEYS, cleanTenant);
      if (cleanEmail) writeStoredValue([USER_STORAGE_KEY], cleanEmail);
      if (session.role) writeStoredValue([ROLE_STORAGE_KEY], normRole);
      if (session.apiKey) writeStoredValue(['saare_api_key'], toSafeText(session.apiKey));
      if (session.planId || session.plan) {
        writeStoredValue(['saare_plan_id'], toSafeText(session.planId || session.plan));
      }

      nodeRequestSeqRef.current += 1;
      activeTenantRef.current = cleanTenant;
      syncApiTenant(cleanTenant);

      setHasSessionToken(Boolean(cleanToken));
      setTenantId(cleanTenant);
      setUserEmailState(cleanEmail);
      setRoleState(normRole);
      setRouteModeState(
        toSafeText(apiService?.getRouteMode ? apiService.getRouteMode() : 'CLOUD_EDGE', 'CLOUD_EDGE')
      );

      if (cleanTenant) {
        dispatchBridgeCommand('SAARE_GET_EVIDENCE_TRACES', { tenantId: cleanTenant });
      }

      pushActivity({
        module: 'SESSION',
        action: 'ACTIVATE_SESSION',
        status: EXECUTION_STATUS.VERIFIED,
        summary: `Sesi├│n activa para [${cleanTenant || 'SIN_TENANT'}] (${normRole}).`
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
        const targetPath = toSafeText(target?.path, '/overview');
        if (currentPath !== targetPath) {
          window.history.pushState({ routeId: toSafeText(target?.id) }, '', `${targetPath}${search}`);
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
      const clean = isValidConsoleTenantId(nextTenantId)
        ? normalizeConsoleTenantId(nextTenantId)
        : '';
      if (clean) {
        writeStoredValue([LOGGED_OUT_FLAG_KEY], '');
      }
      const hasToken = syncSessionTokenState();

      if (clean === activeTenantRef.current) {
        syncApiTenant(clean);
        if (clean && !isExplicitLogoutFlagSet()) {
          dispatchBridgeCommand('SAARE_GET_EVIDENCE_TRACES', { tenantId: clean });
        }
        return;
      }

      nodeRequestSeqRef.current += 1;
      activeTenantRef.current = clean;
      syncApiTenant(clean);
      setTenantId(clean);
      writeStoredValue(TENANT_STORAGE_KEYS, clean);
      patchStoredSessionObject({ tenantId: clean, tenant: clean });
      setBridgeEvidenceTraces([]);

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

      if (clean && !isExplicitLogoutFlagSet()) {
        dispatchBridgeCommand('SAARE_GET_EVIDENCE_TRACES', { tenantId: clean });
      }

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
      const safeTargetMode = toSafeText(targetMode, 'CLOUD_EDGE');
      if (!apiService?.setRouteMode) {
        setRouteModeState(safeTargetMode);
        return { mode: safeTargetMode };
      }
      try {
        const res = await apiService.setRouteMode(safeTargetMode);
        const applied = toSafeText(res?.mode, safeTargetMode);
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
          summary: toSafeText(err?.message, `No se pudo cambiar la ruta a ${safeTargetMode}.`)
        });
        throw err;
      }
    },
    [pushActivity]
  );

  const refreshNodeStatus = useCallback(async () => {
    const reqTenant = isValidConsoleTenantId(activeTenantRef.current || tenantId || '')
      ? normalizeConsoleTenantId(activeTenantRef.current || tenantId || '')
      : '';
    const seq = ++nodeRequestSeqRef.current;
    const hasToken = syncSessionTokenState();
    syncApiTenant(reqTenant);

    if (isExplicitLogoutFlagSet() || !reqTenant || !hasToken) {
      if (seq === nodeRequestSeqRef.current) {
        setNodeStatus(normalizeNodeStatus({ status: 'NO_DISPONIBLE', healthy: false }, reqTenant));
        setLoadingNode(false);
      }
      return null;
    }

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
          summary: 'Sesi├│n no autorizada o expirada al consultar el estado del nodo (HTTP 401).'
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
        summary: toSafeText(err?.message, 'Error consultando estado del nodo.')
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
      clearActivityLog,
      bridgeEvidenceTraces,
      requestEvidenceTraces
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
      setLastVerification,
      activityLog,
      pushActivity,
      clearActivityLog,
      bridgeEvidenceTraces,
      requestEvidenceTraces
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
