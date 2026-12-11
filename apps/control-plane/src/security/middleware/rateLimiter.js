// rateLimiter.js — Limitador de Tasa Distribuido por Isolates
const MAX_TRACKED_KEYS = 2000;

function normalizeTenantKey(rawTenant) {
  if (!rawTenant || typeof rawTenant !== "string") return "";
  const cleaned = rawTenant
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_:-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
  return /^[A-Z0-9_:-]{2,64}$/.test(cleaned) ? cleaned : "";
}

export class DistributedRateLimiter {
  constructor(windowMs = 60000, defaultMaxRequests = 100) {
    this.windowMs = Math.max(1000, Number(windowMs) || 60000);
    this.defaultMaxRequests = Math.max(1, Number(defaultMaxRequests) || 100);
    this.requests = new Map();
  }

  _pruneExpired(now) {
    for (const [key, list] of this.requests.entries()) {
      const active = list.filter((t) => now - t < this.windowMs);
      if (active.length === 0) {
        this.requests.delete(key);
      } else {
        this.requests.set(key, active);
      }
    }

    if (this.requests.size > MAX_TRACKED_KEYS) {
      const excess = this.requests.size - MAX_TRACKED_KEYS;
      let removed = 0;
      for (const key of this.requests.keys()) {
        this.requests.delete(key);
        removed++;
        if (removed >= excess) break;
      }
    }
  }

  isAllowed(tenantId, maxRequests = this.defaultMaxRequests) {
    const now = Date.now();
    this._pruneExpired(now);

    const cleanTenant = normalizeTenantKey(tenantId);
    if (!cleanTenant) {
      return {
        allowed: false,
        tenantId: "",
        limit: 0,
        remaining: 0,
        resetInMs: 0,
        reason: "400 Bad Request: Identificador de scope/tenant inválido o ausente"
      };
    }

    const limit = Math.max(1, Number(maxRequests) || this.defaultMaxRequests);
    const prevTimestamps = this.requests.get(cleanTenant) || [];
    const activeTimestamps = prevTimestamps.filter((t) => now - t < this.windowMs);

    if (activeTimestamps.length >= limit) {
      this.requests.set(cleanTenant, activeTimestamps);
      const oldest = activeTimestamps[0] ?? now;
      return {
        allowed: false,
        tenantId: cleanTenant,
        limit,
        remaining: 0,
        resetInMs: Math.max(0, this.windowMs - (now - oldest)),
        reason: "429 Too Many Requests: Cuota de Tenant excedida (Noisy Neighbor Protection)"
      };
    }

    const updated = [...activeTimestamps, now];
    this.requests.set(cleanTenant, updated);

    return {
      allowed: true,
      tenantId: cleanTenant,
      limit,
      remaining: Math.max(0, limit - updated.length),
      resetInMs: this.windowMs
    };
  }

  check(tenantId, maxRequests = this.defaultMaxRequests) {
    return this.isAllowed(tenantId, maxRequests);
  }
}

export default DistributedRateLimiter;