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

export async function saareFetch(endpoint, options = {}) {
  let session = {};
  try {
    const rawSession = readStorageItem('saare_session');
    session = rawSession ? JSON.parse(rawSession) : {};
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

  const baseUrl = String(
    SAARE_CONFIG?.CONTROL_PLANE_URL || SAARE_CONFIG?.API_BASE_URL || 'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');

  const cleanEndpoint = String(endpoint || '').startsWith('/') ? endpoint : `/${endpoint}`;
  const { overrideTenant, overrideRole, headers: customHeaders, ...fetchOptions } = options;

  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(tenant ? { 'x-saare-tenant': tenant } : {}),
    ...(role ? { 'x-saare-role': role } : {}),
    ...(customHeaders || {})
  };

  const response = await fetch(`${baseUrl}${cleanEndpoint}`, {
    ...fetchOptions,
    headers
  });

  if (response.status === 401 || response.status === 403) {
    console.warn('[SAARE Security] Sesión o tenant no autorizados');
  }

  const text = await response.text().catch(() => '');
  let parsed = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      error: parsed?.error || parsed?.message || `Error HTTP ${response.status}`,
      ...parsed
    };
  }

  return parsed;
}