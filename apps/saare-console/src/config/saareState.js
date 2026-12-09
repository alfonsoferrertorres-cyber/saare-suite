// saare-console/src/config/saareState.js — Configuración Global Multitenant S.A.A.R.E.

const OVERRIDE_VAULT_STORAGE_KEY = 'saare_override_vault_host';
const DEFAULT_CONTROL_PLANE_URL = 'https://api.saare.es';

const getEnvVar = (keys, fallback = '') => {
  const keyList = Array.isArray(keys) ? keys : [keys];
  try {
    for (const key of keyList) {
      if (
        typeof import.meta !== 'undefined' &&
        import.meta.env &&
        import.meta.env[key] !== undefined &&
        String(import.meta.env[key]).trim() !== ''
      ) {
        return String(import.meta.env[key]).trim();
      }
      if (
        typeof process !== 'undefined' &&
        process.env &&
        process.env[key] !== undefined &&
        String(process.env[key]).trim() !== ''
      ) {
        return String(process.env[key]).trim();
      }
    }
  } catch {
    // Fallback silencioso en entornos restringidos
  }
  return fallback;
};

const getFiniteNumberEnv = (keys, fallback) => {
  const raw = getEnvVar(keys, '');
  if (raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseBooleanEnv = (keys, fallback = true) => {
  const raw = String(getEnvVar(keys, '')).trim().toLowerCase();
  if (!raw) return fallback;
  if (['1', 'true', 'yes', 'si', 'sí', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return fallback;
};

const isValidVaultHost = (rawUrl = '') => {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === '127.0.0.1' || host === 'localhost';
    }
    return false;
  } catch {
    return false;
  }
};

const stripTrailingApiSuffix = (rawUrl = '') =>
  String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');

const resolveControlPlaneUrl = () => {
  if (typeof window !== 'undefined') {
    try {
      const savedOverride =
        window.sessionStorage?.getItem(OVERRIDE_VAULT_STORAGE_KEY) ||
        window.localStorage?.getItem(OVERRIDE_VAULT_STORAGE_KEY) ||
        '';
      if (savedOverride && isValidVaultHost(savedOverride)) {
        return stripTrailingApiSuffix(savedOverride);
      }
    } catch {
      // Ignorar restricciones de almacenamiento
    }
  }

  const configured = getEnvVar(
    ['VITE_SAARE_CONTROL_PLANE_URL', 'VITE_CONTROL_PLANE_URL', 'VITE_SAARE_API_BASE_URL', 'VITE_API_BASE_URL'],
    DEFAULT_CONTROL_PLANE_URL
  );
  const cleaned = stripTrailingApiSuffix(configured);
  return cleaned || DEFAULT_CONTROL_PLANE_URL;
};

const resolvedControlPlaneUrl = resolveControlPlaneUrl();
const resolvedApiBaseUrl = `${resolvedControlPlaneUrl}/api/v1`;

export const SAARE_CONFIG = Object.freeze({
  SPEC_VERSION: getEnvVar(['VITE_SPEC_VERSION', 'VITE_SAARE_SPEC_VERSION'], 'v12.1'),
  SGP_VERSION: getEnvVar(['VITE_SGP_VERSION', 'VITE_SGP_PROTOCOL_VERSION'], 'SGP 1.0'),
  BUILD_VERSION: getEnvVar(['VITE_BUILD_VERSION'], 'PRODUCTION'),
  COMPANY_NAME: getEnvVar(['VITE_COMPANY_NAME'], 'S.A.A.R.E. Technologies S.L.'),

  API_BASE_URL: resolvedApiBaseUrl,
  CONTROL_PLANE_URL: resolvedControlPlaneUrl,
  LOCAL_SIDECAR_URL: getEnvVar(
    ['VITE_LOCAL_SIDECAR_URL', 'VITE_SAARE_LOCAL_SIDECAR_URL'],
    'http://127.0.0.1:8080/api/v1/validate'
  ).replace(/\/+$/, ''),
  EXTENSION_ID: getEnvVar(['VITE_SAARE_EXTENSION_ID', 'VITE_EXTENSION_ID'], ''),

  DEFAULT_TENANT: getEnvVar(['VITE_SAARE_DEFAULT_TENANT', 'VITE_DEFAULT_TENANT'], ''),
  DEFAULT_USER: getEnvVar(['VITE_SAARE_DEFAULT_USER', 'VITE_DEFAULT_USER'], ''),
  DEFAULT_ROLE: getEnvVar(['VITE_SAARE_DEFAULT_ROLE', 'VITE_DEFAULT_ROLE'], 'READ_ONLY'),
  TRUST_ANCHOR: getEnvVar(['VITE_TRUST_ANCHOR', 'VITE_SAARE_TRUST_ANCHOR'], ''),
  SAFE_CREATIVE_ID: getEnvVar(['VITE_SAFE_CREATIVE_ID', 'VITE_SAARE_SAFE_CREATIVE_ID'], ''),

  EXPEDIENTE_MASTER: getEnvVar(['VITE_EXPEDIENTE_MASTER'], 'MS3V-RECON-VALID-2026-ALF-0521'),
  MERKLE_ROOT_VERSION: getEnvVar(['VITE_MERKLE_ROOT_VERSION'], 'SGP-1.0'),
  LEGAL_FRAMEWORK: getEnvVar(
    ['VITE_LEGAL_FRAMEWORK'],
    'EU AI Act / RGPD / ISO/IEC 42001 / CCN-STIC 863 / ISO 27037'
  ),

  MODULES: Object.freeze({
    RUNTIME: Object.freeze({
      code: 'SEGURIDAD-OPERATIVA',
      label: 'Seguridad operativa',
      path: '/runtime',
      description: 'Filtrado ex-ante en tiempo de ejecución y controles operativos en vivo'
    }),
    GOVERNANCE: Object.freeze({
      code: 'CUMPLIMIENTO-NORMATIVO',
      label: 'Cumplimiento normativo',
      path: '/governance',
      description: 'Marcos normativos, control HITL, expedientes y cartera multi-tenant'
    })
  }),

  PORTFOLIO: Object.freeze({
    HIDE_DEMO_BY_DEFAULT: parseBooleanEnv(['VITE_HIDE_DEMO_CLIENTS'], false),
    HIDDEN_STORAGE_KEY: 'saare_hidden_portfolio_tenants',
    SEATS_STORAGE_PREFIX: 'saare_tenant_seats_v1_',
    MAX_SEATS_PER_TENANT: getFiniteNumberEnv(['VITE_MAX_SEATS_PER_TENANT'], 10000)
  }),

  GOVERNANCE: Object.freeze({
    AI_IS_RESPONSIBLE_SUBJECT: false,
    TENANT_ISOLATION_STRICT: parseBooleanEnv(['VITE_TENANT_ISOLATION_STRICT'], true),
    HITL_REQUIRED_BY_DEFAULT: parseBooleanEnv(['VITE_HITL_REQUIRED_BY_DEFAULT'], true),
    RESPONSIBILITY_CHAIN: Object.freeze([
      'ABOGADO_PROFESIONAL',
      'DESPACHO_EMPRESA',
      'PROVEEDOR_DESARROLLADOR',
      'CLIENTE_USUARIO'
    ]),
    PRECEDENTS_REFERENCE: Object.freeze([
      'MATA_V_AVIANCA_2023',
      'PARK_V_KIM_2024',
      'MOFFATT_V_AIR_CANADA_2024'
    ])
  }),

  MODULE_5: Object.freeze({
    BOOTSTRAP_COMMAND: getEnvVar(
      ['VITE_BOOTSTRAP_COMMAND'],
      'Iniciar_cumplimiento_exante_saare --route-vault=D1'
    ),
    WITNESS_TAG: getEnvVar(['VITE_WITNESS_TAG'], '[SAARE-COMPLIANCE-L7-OK]'),
    ROUTE_VAULT: getEnvVar(['VITE_ROUTE_VAULT'], 'D1'),
    LATENCY_THRESHOLD_MS: getFiniteNumberEnv(['VITE_LATENCY_THRESHOLD_MS'], 1.12),
    FORMAL_TOLERANCE: getFiniteNumberEnv(['VITE_FORMAL_TOLERANCE'], 0.01)
  }),

  ACTIVE_HEADERS: Object.freeze([
    'X-SAARE-L7-DASHBOARD-ACTIVE',
    'X-SAARE-L7-ONPREM-AGNOSTIC-SECURE',
    'X-SAARE-L7-ZERO-DISK-PASS',
    'X-SAARE-L7-FAIL-STOP-ENFORCED'
  ])
});

export default SAARE_CONFIG;