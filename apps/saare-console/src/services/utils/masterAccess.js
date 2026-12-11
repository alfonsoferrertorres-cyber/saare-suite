export const MASTER_FREE_KEY = 'saare2026';

export function normalizeFreeTenantId(rawTenant = '', fallbackEmail = '') {
  const source = String(rawTenant || '').trim() || String(fallbackEmail || '').split('@')[1] || 'FREE_TENANT';
  const cleaned = source
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);

  return cleaned || 'FREE_TENANT';
}

export function validateMasterFreeCode(code = '') {
  return String(code || '').trim() === MASTER_FREE_KEY;
}

export function buildFreeTenantSession({ email, tenantId, role = 'CISO_ADMIN' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanTenant = normalizeFreeTenantId(tenantId, cleanEmail);

  return {
    email: cleanEmail,
    tenantId: cleanTenant,
    role,
    plan: 'FREE_MASTER',
    isFreeAccess: true,
    activatedAt: new Date().toISOString()
  };
}
