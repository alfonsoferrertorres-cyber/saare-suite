// rateLimiter.js — Limitador de Tasa Distribuido por Isolates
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
  }

  isAllowed(tenantId, maxRequests = this.defaultMaxRequests) {
    const now = Date.now();
    this._pruneExpired(now);

    const cleanTenant = tenantId ? String(tenantId).trim().toUpperCase() : "DEFAULT";
    const limit = Math.max(1, Number(maxRequests) || this.defaultMaxRequests);

    const timestamps = this.requests.get(cleanTenant) || [];

    if (timestamps.length >= limit) {
      this.requests.set(cleanTenant, timestamps);
      return {
        allowed: false,
        remaining: 0,
        resetInMs: Math.max(0, this.windowMs - (now - timestamps[0])),
        reason: "429 Too Many Requests: Cuota de Tenant excedida (Noisy Neighbor Protection)"
      };
    }

    timestamps.push(now);
    this.requests.set(cleanTenant, timestamps);

    return {
      allowed: true,
      remaining: Math.max(0, limit - timestamps.length),
      resetInMs: this.windowMs
    };
  }

  check(tenantId, maxRequests = this.defaultMaxRequests) {
    return this.isAllowed(tenantId, maxRequests);
  }
}

export default DistributedRateLimiter;