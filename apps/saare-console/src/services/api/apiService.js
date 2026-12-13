// saare-console/src/services/apiService.js — Cliente API multitenant endurecido para S.A.A.R.E. Control Plane
import { SAARE_CONFIG } from '../../config/saareState';
import {
  EXECUTION_STATUS,
  normalizeNodeStatus,
  normalizeTraceRecord,
  normalizeVerdictResponse,
  normalizeBatchSealResponse,
  normalizeSignatureVerifyResponse
} from '../../config/types/contracts';

const DEFAULT_LOCAL_SIDECAR_URL = 'http://127.0.0.1:8080/api/v1/validate';
const DEFAULT_TIMEOUT_MS = 15000;
const ROUTE_MODE_KEY = 'SAARE_ROUTE_MODE';
const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

const TOKEN_KEYS = ['saare_auth_token', 'saare_token', 'saare_api_key'];
const TENANT_KEYS = ['saare_tenant_domain', 'saare_tenant'];
const USER_KEYS = ['saare_user_email'];
const ROLE_KEYS = ['saare_user_role'];
const EXTRA_KEYS = [
  'saare_api_key',
  'saare_plan_id',
  'saare_email_verified',
  'saare_session',
  'saare_session_user',
  'saare_consent_accepted',
  'saare_linked_node_payload',
  'saare_node_config',
  ROUTE_MODE_KEY
];

let onUnauthorizedCallback = null;
let onAlarmCallback = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorizedCallback = typeof handler === 'function' ? handler : null;
}

export function setAlarmHandler(handler) {
  onAlarmCallback = typeof handler === 'function' ? handler : null;
}

function notifyUnauthorized(endpoint = '') {
  if (typeof onUnauthorizedCallback === 'function') {
    try {
      onUnauthorizedCallback({ status: 401, endpoint });
    } catch {
      // Ignorar errores en callback externo
    }
  }
}

function notifyAlarm(verdict = {}, tenantId = '') {
  if (typeof onAlarmCallback !== 'function' || !verdict || typeof verdict !== 'object') return;
  const decision = String(verdict.decision || '').toUpperCase();
  const hasAlarm = Boolean(verdict.alarm?.triggered) || decision === 'DENY' || decision === 'BLOCK';
  if (!hasAlarm) return;

  try {
    onAlarmCallback({
      tenantId: tenantId || verdict.tenant_id || verdict.tenant || '',
      decision,
      verdict: verdict.verdict || decision,
      alarm: {
        triggered: true,
        severity: verdict.alarm?.severity || (decision === 'DENY' ? 'HIGH' : 'MEDIUM'),
        iso42001_controls: Array.isArray(verdict.alarm?.iso42001_controls)
          ? verdict.alarm.iso42001_controls
          : [],
        rulesTriggered: Array.isArray(verdict.alarm?.rulesTriggered)
          ? verdict.alarm.rulesTriggered
          : [],
        findings: Array.isArray(verdict.alarm?.findings) ? verdict.alarm.findings : []
      },
      timestamp: new Date().toISOString()
    });
  } catch {
    // Ignorar errores en callback de alarma
  }
}

function enrichVerdictWithAlarm(rawVerdict, tenantId = '') {
  const base = rawVerdict && typeof rawVerdict === 'object' ? { ...rawVerdict } : {};
  const decision = String(base.decision || '').toUpperCase();
  const rules = Array.isArray(base.alarm?.rulesTriggered)
    ? base.alarm.rulesTriggered
    : Array.isArray(base.detox?.rulesTriggered)
      ? base.detox.rulesTriggered
      : [];
  const findings = Array.isArray(base.alarm?.findings)
    ? base.alarm.findings
    : Array.isArray(base.detox?.findings)
      ? base.detox.findings
      : [];
  const controls = Array.isArray(base.alarm?.iso42001_controls)
    ? base.alarm.iso42001_controls
    : findings
        .map((f) => f?.iso42001_control)
        .filter((c) => typeof c === 'string' && c.trim().length > 0);

  const isDenied = decision === 'DENY' || decision === 'BLOCK';
  const triggered =
    base.alarm?.triggered !== undefined ? Boolean(base.alarm.triggered) : isDenied || rules.length > 0;

  base.alarm = {
    ...(base.alarm || {}),
    triggered,
    tenant: tenantId || base.alarm?.tenant || base.tenant_id || '',
    severity: base.alarm?.severity || (isDenied ? 'HIGH' : triggered ? 'MEDIUM' : 'INFO'),
    iso42001_controls: controls,
    rulesTriggered: rules,
    findings
  };

  return base;
}

export function sanitizeTenantCode(rawTenant = '') {
  return String(rawTenant || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
}

export function isValidTenantCode(rawTenant = '') {
  const raw = String(rawTenant || '').trim();
  if (!raw || raw.length < 2 || raw.includes('@')) return false;
  return sanitizeTenantCode(raw).length >= 2;
}

function sanitizeTokenValue(rawToken = '') {
  const clean = String(rawToken || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if (!clean || clean.toLowerCase() === 'null' || clean.toLowerCase() === 'undefined') {
    return '';
  }
  return clean;
}

function readSingleStorage(key = '') {
  if (!key || typeof window === 'undefined') return '';
  try {
    const fromSession = window.sessionStorage?.getItem(key);
    if (fromSession && String(fromSession).trim()) return String(fromSession).trim();
    const fromLocal = window.localStorage?.getItem(key);
    if (fromLocal && String(fromLocal).trim()) return String(fromLocal).trim();
  } catch {
    // Ignorar restricciones de almacenamiento del navegador
  }
  return '';
}

function readStorage(keys = []) {
  for (const key of keys) {
    const val = readSingleStorage(key);
    if (val) return val;
  }
  return '';
}

function isExplicitlyLoggedOut() {
  return readSingleStorage(LOGGED_OUT_FLAG_KEY) === '1';
}

function writeStorage(key, value) {
  if (!key || typeof window === 'undefined') return;
  try {
    const cleanVal = String(value || '').trim();
    if (cleanVal) {
      window.localStorage?.setItem(key, cleanVal);
      window.sessionStorage?.setItem(key, cleanVal);
    } else {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    }
  } catch {
    // Ignorar restricciones de almacenamiento del navegador
  }
}

function writeStorageKeys(keys = [], value = '') {
  for (const key of keys) {
    writeStorage(key, value);
  }
}

function resolveLocalSidecarUrl() {
  const envSidecar =
    typeof import.meta !== 'undefined' ? import.meta.env?.VITE_LOCAL_SIDECAR_URL : '';
  return String(envSidecar || SAARE_CONFIG?.LOCAL_SIDECAR_URL || DEFAULT_LOCAL_SIDECAR_URL)
    .trim()
    .replace(/\/+$/, '');
}

function resolveControlPlaneRoot() {
  const envUrl =
    typeof import.meta !== 'undefined'
      ? import.meta.env?.VITE_CONTROL_PLANE_URL || import.meta.env?.VITE_API_URL
      : '';
  const rawBase = String(
    envUrl || SAARE_CONFIG?.CONTROL_PLANE_URL || SAARE_CONFIG?.API_BASE_URL || 'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '');

  return rawBase
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
}

function normalizeControlPlaneEndpoint(endpoint = '') {
  const trimmed = String(endpoint || '').trim();
  const cleanEndpoint = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;

  if (cleanEndpoint.startsWith('/api/v1/') || cleanEndpoint === '/api/v1') {
    return cleanEndpoint;
  }
  if (cleanEndpoint.startsWith('/v1/') || cleanEndpoint === '/v1') {
    return `/api${cleanEndpoint}`;
  }
  return `/api/v1${cleanEndpoint}`;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  if (typeof AbortController === 'undefined' || options.signal) {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function safeParseJson(res) {
  if (!res || typeof res.json !== 'function') return {};
  return res.json().catch(() => ({}));
}

export function getAuthContext() {
  const cleanRoot = resolveControlPlaneRoot();
  const baseUrl = `${cleanRoot}/api/v1`;

  if (isExplicitlyLoggedOut()) {
    return { token: '', tenant: '', user: '', role: '', baseUrl, cleanRoot };
  }

  const token = sanitizeTokenValue(readStorage(TOKEN_KEYS));
  const rawTenant = readStorage(TENANT_KEYS);
  const tenant = isValidTenantCode(rawTenant) ? sanitizeTenantCode(rawTenant) : '';
  const user = readStorage(USER_KEYS).trim().toLowerCase();
  const role = readStorage(ROLE_KEYS).trim();

  return { token, tenant, user, role, baseUrl, cleanRoot };
}

function hasBinaryAttachment(payload = {}) {
  if (!payload || typeof payload !== 'object') return false;
  const candidate = payload.file || payload.image || payload.attachment || payload.photo;
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      (('size' in candidate && typeof candidate.text === 'function') ||
        (typeof Blob !== 'undefined' && candidate instanceof Blob))
  );
}

function buildMultipartFormData(payload = {}) {
  const formData = new FormData();
  const attachment = payload.file || payload.image || payload.attachment || payload.photo;
  if (attachment) {
    const fileName =
      typeof attachment.name === 'string' && attachment.name ? attachment.name : 'upload.bin';
    formData.append('file', attachment, fileName);
  }
  for (const [key, val] of Object.entries(payload)) {
    if (val === undefined || val === null) continue;
    if (key === 'file' || key === 'image' || key === 'attachment' || key === 'photo') continue;
    if (typeof val === 'object') {
      formData.append(key, JSON.stringify(val));
    } else {
      formData.append(key, String(val));
    }
  }
  return formData;
}

const SANITIZATION_MODE_KEY = 'saare_sanitization_mode';
export function normalizeSanitizationMode(m = 'NORMAL') { const u = String(m || 'NORMAL').trim().toUpperCase(); return (u === 'DEVELOPER' || u === 'DEV' || u === 'EQUIVALENT' || u === 'PSEUDONYMIZE') ? 'DEVELOPER' : 'NORMAL'; }
export function getSanitizationMode() { return normalizeSanitizationMode(readSingleStorage(SANITIZATION_MODE_KEY) || 'NORMAL'); }
export function setSanitizationMode(m = 'NORMAL') { const n = normalizeSanitizationMode(m); writeSingleStorage(SANITIZATION_MODE_KEY, n); return n; }

export async function saareFetch(endpoint, options = {}) {
  const { token, tenant, user, role, cleanRoot } = getAuthContext();
  const normalizedEndpoint = normalizeControlPlaneEndpoint(endpoint);
  const url = `${cleanRoot}${normalizedEndpoint}`;

  const activeToken = sanitizeTokenValue(
    options.overrideToken !== undefined ? options.overrideToken : token
  );

  const rawTenantOverride =
    options.overrideTenant !== undefined ? options.overrideTenant : tenant;
  const activeTenant = isValidTenantCode(rawTenantOverride)
    ? sanitizeTenantCode(rawTenantOverride)
    : '';

  const activeUser = String(
    options.overrideUser !== undefined ? options.overrideUser : user
  )
    .trim()
    .toLowerCase();
  const activeRole = String(
    options.overrideRole !== undefined ? options.overrideRole : role
  ).trim();

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const customHeaders = options.headers || {};
  const hasExplicitContentType = Object.keys(customHeaders).some(
    (k) => k.toLowerCase() === 'content-type'
  );

  const baseHeaders = {
    ...(!isFormData && !hasExplicitContentType ? { 'Content-Type': 'application/json' } : {}),
    ...(activeTenant ? { 'x-saare-tenant': activeTenant } : {}),
    ...(activeUser ? { 'x-saare-user': activeUser } : {}),
    ...(activeRole ? { 'x-saare-role': activeRole } : {}),
    'x-saare-sanitization-mode': normalizeSanitizationMode(options.overrideSanitizationMode !== undefined ? options.overrideSanitizationMode : getSanitizationMode()),
    ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
    ...(activeToken && activeToken.startsWith('sk_saare_') ? { 'X-API-Key': activeToken } : {}),
    ...customHeaders
  };

  const {
    overrideTenant,
    overrideUser,
    overrideRole,
    overrideToken,
    overrideSanitizationMode,
    timeoutMs,
    ...fetchOptions
  } = options;

  const response = await fetchWithTimeout(
    url,
    {
      ...fetchOptions,
      headers: baseHeaders
    },
    timeoutMs || DEFAULT_TIMEOUT_MS
  );

  if (response && response.status === 401) {
    notifyUnauthorized(normalizedEndpoint);
  }

  return response;
}

export const apiService = {
  setUnauthorizedHandler,
  setAlarmHandler,
  getSanitizationMode,
  setSanitizationMode,

  getToken() {
    if (isExplicitlyLoggedOut()) return '';
    return sanitizeTokenValue(readStorage(TOKEN_KEYS));
  },

  hasToken() {
    return Boolean(this.getToken());
  },

  setToken(nextToken = '', { tenantId = '' } = {}) {
    const cleanToken = sanitizeTokenValue(nextToken);
    if (cleanToken) {
      writeStorage(LOGGED_OUT_FLAG_KEY, '');
      writeStorageKeys(['saare_auth_token', 'saare_token'], cleanToken);
      if (tenantId && isValidTenantCode(tenantId)) {
        writeStorageKeys(TENANT_KEYS, sanitizeTenantCode(tenantId));
      }
    } else {
      writeStorageKeys(['saare_auth_token', 'saare_token'], '');
    }
    return cleanToken;
  },

  clearToken() {
    writeStorageKeys(['saare_auth_token', 'saare_token'], '');
  },

  setSession({ token, tenant, email, role } = {}) {
    writeStorage(LOGGED_OUT_FLAG_KEY, '');
    if (token !== undefined) {
      this.setToken(token, { tenantId: tenant });
    }
    if (tenant !== undefined) {
      this.setTenant(tenant);
    }
    if (email !== undefined) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      writeStorageKeys(USER_KEYS, cleanEmail);
    }
    if (role !== undefined) {
      const cleanRole = String(role || '').trim();
      writeStorageKeys(ROLE_KEYS, cleanRole);
    }
  },

  async verifyToken(overrideToken = '', overrideTenant = '') {
    const cleanToken = sanitizeTokenValue(
      overrideToken !== undefined && overrideToken !== '' ? overrideToken : this.getToken()
    );
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(overrideTenant || tenant)
      ? sanitizeTenantCode(overrideTenant || tenant)
      : '';

    if (!cleanToken) {
      return { valid: false, authenticated: false, status: 401, error: 'No hay token configurado.' };
    }
    try {
      const res = await saareFetch('/auth/verifylicense', {
        method: 'POST',
        overrideToken: cleanToken,
        ...(targetTenant ? { overrideTenant: targetTenant } : {}),
        body: JSON.stringify({
          purpose: 'VERIFY_TOKEN',
          ...(targetTenant ? { tenantId: targetTenant, tenant: targetTenant } : {})
        })
      });
      const data = await safeParseJson(res);
      const isAuthenticated = Boolean(res?.ok && data?.authenticated === true);
      return {
        ...data,
        valid: isAuthenticated,
        authenticated: isAuthenticated,
        status: res?.status || 0,
        ...(isAuthenticated
          ? {}
          : { error: data?.message || data?.error || 'Token no verificado o sesión no autenticada.' })
      };
    } catch (e) {
      return {
        valid: false,
        authenticated: false,
        status: 0,
        error: e?.message || 'Error verificando token.'
      };
    }
  },

  async listApiTokens(overrideTenant = '') {
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(overrideTenant || tenant)
      ? sanitizeTenantCode(overrideTenant || tenant)
      : '';
    if (!targetTenant) return [];
    try {
      const res = await saareFetch(`/auth/tokens?tenant=${encodeURIComponent(targetTenant)}`, {
        method: 'GET',
        overrideTenant: targetTenant
      });
      if (!res || !res.ok) return [];
      const data = await safeParseJson(res);
      const list = Array.isArray(data) ? data : data?.tokens || data?.items || [];
      return list.filter((item) => {
        const itemTenant = sanitizeTenantCode(item?.tenantId || item?.tenant_id || item?.tenant || '');
        return !itemTenant || itemTenant === targetTenant;
      });
    } catch {
      return [];
    }
  },

  async createApiToken({ label = 'console-token', expiresInDays = 30, scopes = [], tenantId = '' } = {}) {
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(tenantId || tenant)
      ? sanitizeTenantCode(tenantId || tenant)
      : '';
    if (!targetTenant) {
      throw new Error('Se requiere un Tenant ID válido para generar un token.');
    }
    const res = await saareFetch('/auth/tokens', {
      method: 'POST',
      overrideTenant: targetTenant,
      body: JSON.stringify({
        tenantId: targetTenant,
        tenant: targetTenant,
        label: String(label || 'console-token').trim(),
        expiresInDays: Number(expiresInDays) || 30,
        scopes: Array.isArray(scopes) ? scopes : []
      })
    });
    const data = await safeParseJson(res);
    if (!res.ok) {
      const err = new Error(data?.message || data?.error || `Error creando token (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    const issuedToken = sanitizeTokenValue(data?.token || data?.access_token || data?.apiKey || '');
    return {
      ...data,
      tenantId: targetTenant,
      token: issuedToken
    };
  },

  async revokeApiToken(tokenId = '', overrideTenant = '') {
    const cleanId = String(tokenId || '').trim();
    if (!cleanId) {
      throw new Error('Se requiere el identificador del token a revocar.');
    }
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(overrideTenant || tenant)
      ? sanitizeTenantCode(overrideTenant || tenant)
      : '';
    if (!targetTenant) {
      throw new Error('Se requiere un Tenant ID válido para revocar el token.');
    }
    const res = await saareFetch(
      `/auth/tokens/${encodeURIComponent(cleanId)}?tenant=${encodeURIComponent(targetTenant)}`,
      {
        method: 'DELETE',
        overrideTenant: targetTenant
      }
    );
    const data = await safeParseJson(res);
    if (!res.ok) {
      const err = new Error(data?.message || data?.error || `Error revocando token (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return { revoked: true, id: cleanId, tenantId: targetTenant, ...data };
  },

  async rotateToken({ tokenId = '', tenantId = '' } = {}) {
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(tenantId || tenant)
      ? sanitizeTenantCode(tenantId || tenant)
      : '';
    if (!targetTenant) {
      throw new Error('Se requiere un Tenant ID válido para rotar el token.');
    }
    const res = await saareFetch('/auth/tokens/rotate', {
      method: 'POST',
      overrideTenant: targetTenant,
      body: JSON.stringify({
        ...(tokenId ? { tokenId: String(tokenId).trim() } : {}),
        tenantId: targetTenant,
        tenant: targetTenant
      })
    });
    const data = await safeParseJson(res);
    if (!res.ok) {
      const err = new Error(data?.message || data?.error || `Error rotando token (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    const nextToken = sanitizeTokenValue(data?.token || data?.access_token || '');
    if (nextToken) {
      this.setToken(nextToken, { tenantId: targetTenant });
    }
    return {
      ...data,
      tenantId: targetTenant,
      token: nextToken
    };
  },

  async listSeats(overrideTenant = '') {
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(overrideTenant || tenant)
      ? sanitizeTenantCode(overrideTenant || tenant)
      : '';
    if (!targetTenant) {
      return { maxSeats: 2, usedSeats: 0, users: [] };
    }
    const res = await saareFetch(`/executive/seats?tenant=${encodeURIComponent(targetTenant)}`, {
      method: 'GET',
      overrideTenant: targetTenant
    });
    const data = await safeParseJson(res);
    if (!res.ok) {
      const err = new Error(data?.message || data?.error || `Error consultando asientos (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    const users = Array.isArray(data?.users) ? data.users : Array.isArray(data?.seats) ? data.seats : [];
    const maxSeats = Math.max(1, Number(data?.maxSeats ?? data?.seatsLimit) || 2);
    const usedSeats = Number.isFinite(Number(data?.usedSeats)) ? Number(data.usedSeats) : users.length;
    return { maxSeats, usedSeats, users };
  },

  async assignSeat({ email = '', name = '', role = 'DPO_GRC_LEVEL_2', tenantId = '' } = {}) {
    const { tenant, user } = getAuthContext();
    const targetTenant = isValidTenantCode(tenantId || tenant)
      ? sanitizeTenantCode(tenantId || tenant)
      : '';
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!targetTenant || !cleanEmail) {
      throw new Error('Se requiere un Tenant ID válido y el correo del operador.');
    }
    const res = await saareFetch('/executive/seats/assign', {
      method: 'POST',
      overrideTenant: targetTenant,
      body: JSON.stringify({
        tenantId: targetTenant,
        tenant: targetTenant,
        email: cleanEmail,
        name: String(name || cleanEmail.split('@')[0]).trim(),
        role: String(role || 'DPO_GRC_LEVEL_2').trim(),
        ownerEmail: user
      })
    });
    const data = await safeParseJson(res);
    if (!res.ok) {
      const err = new Error(data?.message || data?.error || `Error asignando asiento (HTTP ${res.status}).`);
      err.status = res.status;
      throw err;
    }
    return data;
  },

  async revokeExecutiveSeat(overrideTenant = '', email = '') {
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(overrideTenant || tenant)
      ? sanitizeTenantCode(overrideTenant || tenant)
      : '';
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!targetTenant || !cleanEmail) {
      throw new Error('Se requiere un Tenant ID válido y el correo electrónico del asiento a revocar.');
    }

    const res = await saareFetch('/executive/seats/revoke', {
      method: 'POST',
      overrideTenant: targetTenant,
      body: JSON.stringify({
        tenantId: targetTenant,
        tenant: targetTenant,
        email: cleanEmail
      })
    });

    const data = await safeParseJson(res);
    if (!res.ok) {
      const err = new Error(
        data?.message || data?.error || `Error al revocar asiento (HTTP ${res.status}).`
      );
      err.status = res.status;
      throw err;
    }

    return {
      revoked: true,
      tenantId: targetTenant,
      email: cleanEmail,
      ...data
    };
  },

  async revokeSeat(params = {}) {
    return this.revokeExecutiveSeat(params.tenant || params.tenantId, params.email);
  },

  setTenant(nextTenant = '') {
    const clean = isValidTenantCode(nextTenant) ? sanitizeTenantCode(nextTenant) : '';
    if (clean) {
      writeStorage(LOGGED_OUT_FLAG_KEY, '');
    }
    writeStorageKeys(TENANT_KEYS, clean);
    return clean;
  },

  setActiveTenant(nextTenant = '') {
    return this.setTenant(nextTenant);
  },

  getCurrentUser() {
    if (isExplicitlyLoggedOut()) {
      return { email: '', tenantId: '', tenantName: '', role: '' };
    }
    const { user, tenant, role } = getAuthContext();
    return {
      email: user,
      tenantId: tenant,
      tenantName: tenant,
      role
    };
  },

  clearSession() {
    writeStorageKeys(['saare_auth_token', 'saare_token'], '');
    writeStorageKeys(TENANT_KEYS, '');
    writeStorageKeys(USER_KEYS, '');
    writeStorageKeys(ROLE_KEYS, '');
    writeStorageKeys(EXTRA_KEYS, '');
    writeStorage(LOGGED_OUT_FLAG_KEY, '1');
  },

  async login(emailOrPayload, passwordArg = '', tenantIdArg = '') {
    const isObj = emailOrPayload && typeof emailOrPayload === 'object';
    const rawEmail = isObj ? emailOrPayload.email : emailOrPayload;
    const password = isObj ? emailOrPayload.password : passwordArg;
    const rawTenant = isObj
      ? emailOrPayload.tenantId ?? emailOrPayload.tenant ?? ''
      : tenantIdArg;
    const explicitRole = isObj ? String(emailOrPayload.role || '').trim() : '';

    const cleanEmail = String(rawEmail || '').trim().toLowerCase();
    const cleanTenant = isValidTenantCode(rawTenant) ? sanitizeTenantCode(rawTenant) : '';
    const { cleanRoot } = getAuthContext();

    const res = await fetchWithTimeout(`${cleanRoot}/api/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cleanTenant ? { 'x-saare-tenant': cleanTenant } : {}),
        ...(explicitRole ? { 'x-saare-role': explicitRole } : {})
      },
      body: JSON.stringify({
        email: cleanEmail,
        password,
        ...(cleanTenant ? { tenantId: cleanTenant, tenant: cleanTenant } : {}),
        ...(explicitRole ? { role: explicitRole } : {})
      })
    });

    const data = await safeParseJson(res);
    if (!res.ok) {
      if (res.status === 401) {
        notifyUnauthorized('/api/v1/auth/login');
      }
      const err = new Error(
        data?.message || data?.error || `Credenciales no autorizadas (HTTP ${res.status}).`
      );
      err.status = res.status;
      throw err;
    }

    const token = sanitizeTokenValue(data?.token || data?.access_token || data?.accessToken || '');
    const candidateTenant =
      data?.user?.tenantId || data?.user?.tenant_id || data?.tenantId || data?.tenant || cleanTenant;
    const resolvedTenant = isValidTenantCode(candidateTenant)
      ? sanitizeTenantCode(candidateTenant)
      : '';
    const resolvedEmail = String(data?.user?.email || data?.email || cleanEmail)
      .trim()
      .toLowerCase();
    const preservedRole = isExplicitlyLoggedOut() ? '' : readStorage(ROLE_KEYS).trim();
    const resolvedRole = String(
      data?.user?.role || data?.role || explicitRole || preservedRole || ''
    ).trim();

    writeStorage(LOGGED_OUT_FLAG_KEY, '');
    if (token) writeStorageKeys(['saare_auth_token', 'saare_token'], token);
    if (resolvedTenant) writeStorageKeys(TENANT_KEYS, resolvedTenant);
    if (resolvedEmail) writeStorageKeys(USER_KEYS, resolvedEmail);
    if (resolvedRole) writeStorageKeys(ROLE_KEYS, resolvedRole);

    return {
      ...data,
      token,
      user: {
        ...(data?.user || {}),
        email: resolvedEmail,
        tenantId: resolvedTenant,
        ...(resolvedRole ? { role: resolvedRole } : {})
      }
    };
  },

  getRouteMode() {
    if (isExplicitlyLoggedOut()) return 'CLOUD_EDGE';
    const mode = readStorage([ROUTE_MODE_KEY]);
    return mode === 'LOCAL_SIDECAR' ? 'LOCAL_SIDECAR' : 'CLOUD_EDGE';
  },

  async setRouteMode(targetMode) {
    const { token, tenant, baseUrl } = getAuthContext();
    const sidecarUrl = resolveLocalSidecarUrl();

    if (targetMode === 'LOCAL_SIDECAR') {
      const probe = await fetchWithTimeout(
        sidecarUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(tenant ? { 'x-saare-tenant': tenant } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            prompt: 'PING_HEALTH_CHECK',
            scenario: 'HEALTH',
            ...(tenant ? { tenant_id: tenant, tenant } : {})
          })
        },
        5000
      );
      if (!probe.ok) {
        throw new Error(`El agente local respondió con estado HTTP ${probe.status}.`);
      }
      writeStorage(LOGGED_OUT_FLAG_KEY, '');
      writeStorage(ROUTE_MODE_KEY, 'LOCAL_SIDECAR');
      return { mode: 'LOCAL_SIDECAR', endpoint: sidecarUrl };
    }

    writeStorage(ROUTE_MODE_KEY, 'CLOUD_EDGE');
    return { mode: 'CLOUD_EDGE', endpoint: `${baseUrl}/chat/completions` };
  },

  downloadNativeSidecar(overrideTenant) {
    const { tenant, cleanRoot } = getAuthContext();
    const rawTarget = overrideTenant !== undefined ? overrideTenant : tenant;
    const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const query = targetTenant ? `?tenant=${encodeURIComponent(targetTenant)}` : '';
    const sidecarUrl = `${cleanRoot}/api/v1/deploy/sidecar-zip${query}`;

    const link = document.createElement('a');
    link.href = sidecarUrl;
    link.download = `saare_native_sidecar_${(targetTenant || 'tenant').toLowerCase()}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  async getKpis(startDate, endDate, overrideTenant) {
    if (isExplicitlyLoggedOut() && overrideTenant === undefined) return null;
    const { tenant } = getAuthContext();
    const rawTarget = overrideTenant !== undefined ? overrideTenant : tenant;
    const activeTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
    if (!activeTenant) return null;

    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    params.set('tenant', activeTenant);

    try {
      const res = await saareFetch(`/metrics/tenants?${params.toString()}`, {
        method: 'GET',
        overrideTenant: activeTenant
      });
      if (res && res.status === 401) {
        return { unauthorized: true, status: 401 };
      }
      if (res && res.ok) {
        const data = await safeParseJson(res);
        const rows = Array.isArray(data?.data) ? data.data : [];
        const scopedRows = rows.filter(
          (r) => sanitizeTenantCode(r?.tenant_id || r?.tenantId || r?.tenant) === activeTenant
        );
        const total = scopedRows.reduce((acc, r) => acc + Number(r.total_prompts ?? 0), 0);
        const denied = scopedRows.reduce((acc, r) => acc + Number(r.bloqueados_pii ?? 0), 0);
        const allowed = scopedRows.reduce((acc, r) => acc + Number(r.aprobados ?? 0), 0);

        return {
          totalInterceptions: total,
          allowedActions: allowed || (total >= denied ? total - denied : 0),
          deniedActions: denied,
          reviewActions: 0,
          averageLatencyMs: 0,
          activeSellersCount: 0,
          activeTenantsCount: scopedRows.length
        };
      }
    } catch (e) {
      console.warn('[SAARE API] Error en KPIs:', e);
    }
    return null;
  },

  async getTelemetryTraces(params = {}) {
    try {
      if (isExplicitlyLoggedOut() && params.tenant === undefined && !params.token) {
        return [];
      }
      const { tenant, user } = getAuthContext();
      const parsedLimit = Number(params.limit);
      const safeLimit =
        Number.isFinite(parsedLimit) && parsedLimit > 0
          ? Math.min(Math.floor(parsedLimit), 500)
          : 100;

      const rawTenant = params.tenant !== undefined ? params.tenant : tenant;
      const activeTenant = isValidTenantCode(rawTenant) ? sanitizeTenantCode(rawTenant) : '';
      if (!activeTenant) return [];

      const activeUser = String(
        params.user !== undefined ? params.user : user
      )
        .trim()
        .toLowerCase();

      const searchParams = new URLSearchParams({
        limit: String(safeLimit),
        tenant: activeTenant
      });
      if (activeUser) searchParams.set('user', activeUser);

      const res = await saareFetch(`/traces?${searchParams.toString()}`, {
        method: 'GET',
        overrideTenant: activeTenant,
        overrideUser: activeUser,
        overrideRole: params.role,
        overrideToken: params.token
      });

      if (res && res.status === 401) {
        return [];
      }
      if (res && res.ok) {
        const data = await safeParseJson(res);
        const list = Array.isArray(data)
          ? data
          : data.traces || data.evidences || data.runs || [];

        return list
          .filter((item) => {
            const explicitTenant = sanitizeTenantCode(
              item?.tenant_id ||
                item?.tenantId ||
                item?.tenant ||
                item?.raw?.tenant_id ||
                item?.raw?.tenantId ||
                item?.raw?.tenant ||
                ''
            );
            return explicitTenant === activeTenant;
          })
          .map((item) => {
            const normalized = normalizeTraceRecord(item, activeTenant);
            return {
              ...item,
              ...normalized,
              timestamp:
                normalized?.timestamp ||
                item?.timestamp ||
                item?.createdAt ||
                item?.ts ||
                '',
              hash:
                normalized?.hash ||
                item?.hash ||
                item?.canonical_jcs_sha256 ||
                item?.merkleRoot ||
                ''
            };
          });
      }
    } catch (e) {
      console.warn('[SAARE API] Error al recuperar trazas de telemetría:', e);
    }
    return [];
  },

  async getNodeStatus(overrideTenant) {
    const { tenant } = getAuthContext();
    const rawTarget = overrideTenant !== undefined ? overrideTenant : tenant;
    const activeTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
    try {
      const res = await saareFetch('/health', {
        method: 'GET',
        overrideTenant: activeTenant
      });
      if (res && res.status === 401) {
        return { unauthorized: true, status: 401, healthy: false };
      }
      if (res && res.ok) {
        const data = await safeParseJson(res);
        return normalizeNodeStatus(
          {
            ...data,
            trustAnchor: data.trustAnchor || SAARE_CONFIG?.TRUST_ANCHOR || ''
          },
          activeTenant
        );
      }
    } catch (e) {
      console.warn('[SAARE API] Error consultando estado del nodo:', e);
    }

    return normalizeNodeStatus(
      {
        status: 'NO_DISPONIBLE',
        healthy: false,
        trustAnchor: SAARE_CONFIG?.TRUST_ANCHOR || ''
      },
      activeTenant
    );
  },

  async interceptPrompt(payloadOrPrompt, context = {}) {
    const { tenant, user, role, token } = getAuthContext();
    const routeMode = this.getRouteMode();
    const sidecarUrl = resolveLocalSidecarUrl();

    let bodyData = {};
    if (typeof payloadOrPrompt === 'string') {
      bodyData = {
        prompt: payloadOrPrompt,
        tenant: context.tenant !== undefined ? context.tenant : tenant,
        user: context.user !== undefined ? context.user : user,
        role: context.role !== undefined ? context.role : role,
        ...context
      };
    } else if (payloadOrPrompt && typeof payloadOrPrompt === 'object') {
      bodyData = {
        tenant,
        user,
        role,
        ...payloadOrPrompt,
        ...context
      };
    }

    const isSimulation = Boolean(
      bodyData.simulation === true ||
        String(bodyData.mode || '').toUpperCase() === 'SIMULATION'
    );
    const activeToken = bodyData.token !== undefined ? bodyData.token : token;
    const { token: _omitToken, ...rawBody } = bodyData;
    const candidateTenant = rawBody.tenant !== undefined ? rawBody.tenant : tenant;
    const resolvedTenant = isValidTenantCode(candidateTenant)
      ? sanitizeTenantCode(candidateTenant)
      : '';

    if (!resolvedTenant) {
      const result = enrichVerdictWithAlarm(
        normalizeVerdictResponse(
          {
            decision: 'DENY',
            verdict: 'TENANT_REQUIRED',
            error: 'TENANT_REQUIRED',
            message: 'Se requiere un identificador de tenant válido para interceptar prompts.'
          },
          { simulation: isSimulation, tenantId: '' }
        ),
        ''
      );
      notifyAlarm(result, '');
      return result;
    }

    const cleanBody = {
      ...rawBody,
      ...(rawBody.commandCode ? { commandCode: String(rawBody.commandCode).trim() } : {}),
      ...(rawBody.dossierRef ? { dossierRef: String(rawBody.dossierRef).trim() } : {}),
      tenant: resolvedTenant,
      tenant_id: resolvedTenant
    };

    const profileHeaders = {
      ...(cleanBody.browserProfile
        ? { 'x-saare-browser-profile': String(cleanBody.browserProfile) }
        : {}),
      ...(cleanBody.clientProfile
        ? { 'x-saare-client-profile': String(cleanBody.clientProfile) }
        : {})
    };

    if (routeMode === 'LOCAL_SIDECAR') {
      try {
        const localRes = await fetchWithTimeout(
          sidecarUrl,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...profileHeaders,
              'x-saare-tenant': resolvedTenant,
              ...(cleanBody.user
                ? { 'x-saare-user': String(cleanBody.user).trim().toLowerCase() }
                : {}),
              ...(cleanBody.role ? { 'x-saare-role': String(cleanBody.role).trim() } : {}),
              ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {})
            },
            body: JSON.stringify({
              prompt: cleanBody.prompt || '',
              scenario: cleanBody.scenarioId || cleanBody.scenario || 'DEFAULT',
              tenant_id: resolvedTenant,
              tenant: resolvedTenant,
              simulation: isSimulation,
              ...(cleanBody.commandCode ? { commandCode: cleanBody.commandCode } : {}),
              ...(cleanBody.dossierRef ? { dossierRef: cleanBody.dossierRef } : {})
            })
          },
          5000
        );

        const localData = await safeParseJson(localRes);
        const isDeny =
          localData?.verdict === 'DENY' || localRes.status === 403 || !localRes.ok;

        const result = enrichVerdictWithAlarm(
          normalizeVerdictResponse(
            {
              ...localData,
              success: !isDeny,
              route: 'LOCAL_SIDECAR_RAM',
              tenant: resolvedTenant,
              evidence_id: localData?.evidence_hash
                ? `EV-${String(localData.evidence_hash).slice(0, 10).toUpperCase()}`
                : '',
              decision: isDeny ? 'DENY' : 'ALLOW',
              enforcement: {
                verdict: isDeny ? 'DENY' : 'ALLOW',
                sanitizedInRam: true,
                piiDetected: Boolean(localData?.threat_detected),
                ms3vIntegrityHash: localData?.evidence_hash || '',
                latencyMs: localData?.latency_ms ?? 0
              },
              inference: {
                provider: 'LOCAL_SIDECAR',
                responseContent: isDeny ? '' : localData?.clean_prompt || ''
              }
            },
            { simulation: isSimulation, tenantId: resolvedTenant }
          ),
          resolvedTenant
        );
        notifyAlarm(result, resolvedTenant);
        return result;
      } catch (e) {
        const result = enrichVerdictWithAlarm(
          normalizeVerdictResponse(
            {
              decision: 'DENY',
              verdict: 'LOCAL_SIDECAR_UNREACHABLE',
              error: e?.message || 'Error conectando con el agente local.',
              message: e?.message || 'Error conectando con el agente local.'
            },
            { simulation: isSimulation, tenantId: resolvedTenant }
          ),
          resolvedTenant
        );
        notifyAlarm(result, resolvedTenant);
        return result;
      }
    }

    try {
      const useMultipart = hasBinaryAttachment(cleanBody);
      const requestBody = useMultipart
        ? buildMultipartFormData(cleanBody)
        : JSON.stringify(cleanBody);

      const res = await saareFetch('/chat/completions', {
        method: 'POST',
        headers: profileHeaders,
        overrideTenant: resolvedTenant,
        overrideUser: cleanBody.user,
        overrideRole: cleanBody.role,
        overrideToken: activeToken,
        body: requestBody
      });

      const data = await safeParseJson(res);
      if (res && res.ok) {
        const result = enrichVerdictWithAlarm(
          normalizeVerdictResponse(data, {
            simulation: isSimulation,
            tenantId: resolvedTenant
          }),
          resolvedTenant
        );
        notifyAlarm(result, resolvedTenant);
        return result;
      }

      const isAuthError = res?.status === 401;
      const errMsg =
        data.message ||
        data.error ||
        (isAuthError
          ? 'HTTP 401: Sesión no autorizada o token inválido.'
          : `HTTP ${res?.status}: Acceso bloqueado.`);

      const result = enrichVerdictWithAlarm(
        normalizeVerdictResponse(
          {
            ...data,
            decision: 'DENY',
            verdict: isAuthError ? 'UNAUTHORIZED_401' : 'FAIL_CLOSED_BLOCKED',
            httpStatus: res?.status || 0,
            error: errMsg,
            message: errMsg
          },
          { simulation: isSimulation, tenantId: resolvedTenant }
        ),
        resolvedTenant
      );
      notifyAlarm(result, resolvedTenant);
      return result;
    } catch (e) {
      const result = enrichVerdictWithAlarm(
        normalizeVerdictResponse(
          {
            decision: 'DENY',
            verdict: 'FAIL_CLOSED',
            error: e?.message || 'Error en intercepción de prompt.',
            message: e?.message || 'Error en intercepción de prompt.'
          },
          { simulation: isSimulation, tenantId: resolvedTenant }
        ),
        resolvedTenant
      );
      notifyAlarm(result, resolvedTenant);
      return result;
    }
  },

  async verifyEvidenceSignature(hash = '', extra = {}) {
    const cleanHash = String(hash || '').trim();
    const { tenant } = getAuthContext();
    const targetTenant = isValidTenantCode(extra?.tenantId || extra?.tenant || tenant)
      ? sanitizeTenantCode(extra?.tenantId || extra?.tenant || tenant)
      : '';

    if (!cleanHash) {
      return normalizeSignatureVerifyResponse(
        { verified: false, error: 'Hash vacío o no especificado.' },
        ''
      );
    }

    if (!targetTenant) {
      return normalizeSignatureVerifyResponse(
        { verified: false, error: 'Se requiere un Tenant ID válido para verificar la firma.' },
        cleanHash
      );
    }

    try {
      const res = await saareFetch('/evidence/verify', {
        method: 'POST',
        overrideTenant: targetTenant,
        body: JSON.stringify({
          proof: extra.proof || 'SHA256_RFC3161_VALIDATED',
          leafHash: cleanHash,
          merkleRoot: extra.merkleRoot || cleanHash,
          tenantId: targetTenant,
          tenant: targetTenant,
          ...extra
        })
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        return normalizeSignatureVerifyResponse(
          {
            ...data,
            verified: false,
            error: data?.message || data?.error || `HTTP ${res.status}`
          },
          cleanHash
        );
      }
      return normalizeSignatureVerifyResponse(data, cleanHash);
    } catch (e) {
      return normalizeSignatureVerifyResponse(
        { verified: false, error: e?.message || 'Error al verificar firma.' },
        cleanHash
      );
    }
  },

  async sealMerkleBatch(params = {}) {
    const { tenant } = getAuthContext();
    const rawTarget = params.tenantId || params.tenant || tenant || '';
    const targetTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';

    if (!targetTenant) {
      return normalizeBatchSealResponse(
        {
          tsaStatus: EXECUTION_STATUS.FAILED,
          error: 'Se requiere un Tenant ID válido para sellar el lote Merkle.'
        },
        ''
      );
    }

    try {
      const res = await saareFetch('/forensics/batch/seal', {
        method: 'POST',
        overrideTenant: targetTenant,
        body: JSON.stringify({
          ...params,
          tenantId: targetTenant,
          tenant: targetTenant,
          enable2of3Custody: params.enable2of3Custody !== false
        })
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        return normalizeBatchSealResponse(
          {
            ...data,
            tsaStatus: EXECUTION_STATUS.FAILED,
            error: data?.message || data?.error || `HTTP ${res.status}`
          },
          targetTenant
        );
      }
      return normalizeBatchSealResponse(data, targetTenant);
    } catch (e) {
      return normalizeBatchSealResponse(
        {
          tsaStatus: EXECUTION_STATUS.FAILED,
          error: e?.message || 'Error al sellar lote Merkle.'
        },
        targetTenant
      );
    }
  },

  async syncVault(overrideTenant) {
    const { tenant } = getAuthContext();
    const rawTarget = overrideTenant !== undefined ? overrideTenant : tenant;
    const activeTenant = isValidTenantCode(rawTarget) ? sanitizeTenantCode(rawTarget) : '';
    if (!activeTenant) {
      return {
        ok: false,
        status: EXECUTION_STATUS.FAILED,
        error: 'Se requiere un Tenant ID válido para sincronizar la bóveda.'
      };
    }

    try {
      let res = await saareFetch(`/vault/sync?tenant=${encodeURIComponent(activeTenant)}`, {
        method: 'GET',
        overrideTenant: activeTenant
      });
      if (res && res.status === 405) {
        res = await saareFetch('/vault/sync', {
          method: 'POST',
          overrideTenant: activeTenant,
          body: JSON.stringify({ tenantId: activeTenant, tenant: activeTenant })
        });
      }
      const data = await safeParseJson(res);
      if (res && res.ok) {
        return {
          ...data,
          ok: true,
          tenant: activeTenant,
          status: EXECUTION_STATUS.VERIFIED
        };
      }
      return {
        ...data,
        ok: false,
        tenant: activeTenant,
        status: EXECUTION_STATUS.FAILED,
        httpStatus: res?.status || 0
      };
    } catch (e) {
      return {
        ok: false,
        tenant: activeTenant,
        status: EXECUTION_STATUS.FAILED,
        error: e?.message || 'Error sincronizando bóveda.'
      };
    }
  }
};

export const api = apiService;
export default apiService;
