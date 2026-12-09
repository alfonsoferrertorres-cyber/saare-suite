// apps/saare-console/src/api/client.js
import { SAARE_CONFIG } from '../config/saareState';

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

function readStorageItem(key = '') {
  if (typeof window === 'undefined' || !key) return '';
  try {
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
}

function normalizeTenant(id = '') {
  return String(id || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
}

function buildTargetUrl(endpoint = '') {
  const rawBase = String(
    SAARE_CONFIG?.CONTROL_PLANE_URL || SAARE_CONFIG?.API_BASE_URL || 'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '');

  const normalizedBase = rawBase
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');

  const cleanEndpoint = String(endpoint || '').trim();
  const prefixedEndpoint = !cleanEndpoint
    ? '/'
    : cleanEndpoint.startsWith('/')
      ? cleanEndpoint
      : `/${cleanEndpoint}`;

  return `${normalizedBase}${prefixedEndpoint}`;
}

function readStoredSession() {
  try {
    const rawSession = readStorageItem('saare_session');
    const parsedSession = rawSession ? JSON.parse(rawSession) : {};
    return parsedSession && typeof parsedSession === 'object' ? parsedSession : {};
  } catch {
    return {};
  }
}

export async function saareFetch(endpoint, options = {}) {
  const {
    overrideTenant,
    overrideRole,
    headers: customHeaders = {},
    ...fetchOptions
  } = options || {};

  const isLoggedOut = readStorageItem(LOGGED_OUT_FLAG_KEY) === '1';
  const session = isLoggedOut ? {} : readStoredSession();

  const token = isLoggedOut
    ? ''
    : String(
        session.token ||
          readStorageItem('saare_auth_token') ||
          readStorageItem('saare_token') ||
          ''
      )
        .replace(/^Bearer\s+/i, '')
        .trim();

  const rawTenant =
    overrideTenant !== undefined
      ? overrideTenant
      : isLoggedOut
        ? ''
        : (session.tenantId ??
          session.tenant ??
          readStorageItem('saare_tenant_domain') ??
          readStorageItem('saare_tenant') ??
          SAARE_CONFIG?.DEFAULT_TENANT ??
          '');

  const tenant = normalizeTenant(rawTenant);

  const role = String(
    overrideRole !== undefined
      ? overrideRole
      : isLoggedOut
        ? ''
        : (session.role ?? readStorageItem('saare_user_role') ?? SAARE_CONFIG?.DEFAULT_ROLE ?? '')
  ).trim();

  const targetUrl = buildTargetUrl(endpoint);
  const isFormData =
    typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;

  const mergedCustomHeaders = Object.fromEntries(
    Object.entries(customHeaders || {}).filter(([, val]) => val !== undefined && val !== null)
  );

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(tenant ? { 'x-saare-tenant': tenant } : {}),
    ...(role ? { 'x-saare-role': role } : {}),
    ...mergedCustomHeaders
  };

  let response;
  try {
    response = await fetch(targetUrl, {
      ...fetchOptions,
      headers
    });
  } catch (err) {
    const networkMsg = err?.message || 'Error de red o conexión con el Control Plane.';
    return {
      ok: false,
      status: 0,
      error: networkMsg,
      message: networkMsg,
      data: {},
      rawText: ''
    };
  }

  if (response.status === 401 || response.status === 403) {
    console.warn('[SAARE Security] Sesión o tenant no autorizados', {
      status: response.status,
      tenant: tenant || 'sin-tenant'
    });
  }

  const rawText = await response.text().catch(() => '');
  let parsed = {};
  if (rawText) {
    try {
      const jsonVal = JSON.parse(rawText);
      parsed =
        jsonVal && typeof jsonVal === 'object' && !Array.isArray(jsonVal)
          ? jsonVal
          : { items: jsonVal };
    } catch {
      parsed = { message: rawText };
    }
  }

  if (!response.ok) {
    const errorMessage = parsed?.error || parsed?.message || `Error HTTP ${response.status}`;
    return {
      ok: false,
      status: response.status,
      error: errorMessage,
      message: parsed?.message || errorMessage,
      data: parsed,
      rawText,
      ...parsed
    };
  }

  return {
    ...parsed,
    ok: true,
    status: response.status,
    data: parsed,
    rawText
  };
}