// apps/saare-console/src/api/client.js
import { SAARE_CONFIG } from '../config/saareState';

function readStorageItem(key = '') {
  if (typeof window === 'undefined' || !key) return '';
  try {
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || '';
  } catch {
    return '';
  }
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

export async function saareFetch(endpoint, options = {}) {
  let session = {};
  try {
    const rawSession = readStorageItem('saare_session');
    const parsedSession = rawSession ? JSON.parse(rawSession) : {};
    session = parsedSession && typeof parsedSession === 'object' ? parsedSession : {};
  } catch {
    session = {};
  }

  const token = String(
    session.token ||
      readStorageItem('saare_auth_token') ||
      readStorageItem('saare_token') ||
      ''
  )
    .replace(/^Bearer\s+/i, '')
    .trim();

  const tenant = String(
    options.overrideTenant ??
      session.tenantId ??
      session.tenant ??
      readStorageItem('saare_tenant_domain') ??
      readStorageItem('saare_tenant') ??
      SAARE_CONFIG?.DEFAULT_TENANT ??
      ''
  ).trim();

  const role = String(
    options.overrideRole ??
      session.role ??
      readStorageItem('saare_user_role') ??
      SAARE_CONFIG?.DEFAULT_ROLE ??
      ''
  ).trim();

  const targetUrl = buildTargetUrl(endpoint);
  const { overrideTenant, overrideRole, headers: customHeaders, ...fetchOptions } = options;

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(tenant ? { 'x-saare-tenant': tenant } : {}),
    ...(role ? { 'x-saare-role': role } : {}),
    ...(customHeaders || {})
  };

  const response = await fetch(targetUrl, {
    ...fetchOptions,
    headers
  });

  if (response.status === 401 || response.status === 403) {
    console.warn('[SAARE Security] Sesión o tenant no autorizados');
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