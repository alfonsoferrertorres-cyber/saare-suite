// saare-suite/src/config/saareState.js — Configuración Global Multitenant SGP 1.0

function safeReadLocalStorage(key = '') {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const val = localStorage.getItem(key);
    return val && String(val).trim() ? String(val).trim() : null;
  } catch {
    return null;
  }
}

const DEFAULT_TENANT_FALLBACK =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_DEFAULT_TENANT) ||
  'ORGANISMO_DEMO_01';

export const SAARE_CONFIG = {
  SPEC_VERSION: 'SGP 1.0',
  TRUST_ANCHOR:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TRUST_ANCHOR) ||
    'SAARE-MD-IPRES-2026',
  EXPEDIENTE_FRAMEWORK:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_EXPEDIENTE_FRAMEWORK) ||
    'MS3V-RECON-VALID-2026',

  DEFAULT_TENANT: DEFAULT_TENANT_FALLBACK,
  DEFAULT_ROLE:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_DEFAULT_ROLE) ||
    'OPERATIONAL_AGENT_USER',
  DEFAULT_PLAN: 'SANDBOX_FREE',
  API_BASE_URL: String(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL) ||
      'https://api.saare.es'
  ).replace(/\/+$/, ''),
  CONSOLE_URL: String(
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CONSOLE_URL) ||
      'https://console.saare.es'
  ).replace(/\/+$/, ''),
  CONTROL_PLANE_NODE:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_CONTROL_PLANE_NODE) ||
    'saare-control-plane-prod',
  D1_REGION:
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_D1_REGION) ||
    'D1-EU-WESTERN-EUROPE',

  getCurrentContext: () => {
    return {
      userEmail: safeReadLocalStorage('saare_user_email'),
      tenantId: safeReadLocalStorage('saare_tenant_domain') || DEFAULT_TENANT_FALLBACK,
      userRole: safeReadLocalStorage('saare_user_role') || 'OPERATIONAL_AGENT_USER',
      plan: safeReadLocalStorage('saare_user_plan') || 'SANDBOX_FREE',
      token:
        safeReadLocalStorage('saare_auth_token') || safeReadLocalStorage('saare_token'),
    };
  }
};

export default SAARE_CONFIG;