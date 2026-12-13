const DEFAULT_API_BASE = 'https://api.saare.es';

export function sanitizeTenantCode(raw = '') {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
}

export function isValidTenantCode(raw = '') {
  const clean = sanitizeTenantCode(raw);
  return /^[A-Z0-9_-]{2,32}$/.test(clean);
}

export async function saareFetch(path, options = {}) {
  const baseUrl = String(import.meta?.env?.VITE_API_BASE_URL || DEFAULT_API_BASE).replace(/\/+$/, '');
  const cleanPath = String(path || '').startsWith('/') ? path : `/${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (options.tenantId && !headers['x-saare-tenant']) {
    headers['x-saare-tenant'] = sanitizeTenantCode(options.tenantId);
  }
  return fetch(`${baseUrl}${cleanPath}`, {
    ...options,
    headers
  });
}

export const apiService = {
  async login(payload = {}) {
    const res = await saareFetch('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
      tenantId: payload.tenantId || payload.tenant || ''
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    return data;
  },
  async requestOtp(payload = {}) {
    const res = await saareFetch('/api/v1/auth/register/request-otp', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    return data;
  },
  async verifyOtp(payload = {}) {
    const res = await saareFetch('/api/v1/auth/register/verify-otp', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    return data;
  },
  async provisionSandbox(payload = {}) {
    const res = await saareFetch('/api/v1/sandbox/provision', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    return data;
  }
};

export const api = apiService;
export default apiService;
