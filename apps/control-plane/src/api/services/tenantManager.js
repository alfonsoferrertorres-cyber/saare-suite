// control-plane/src/api/services/tenantManager.js â€” S.A.A.R.E. Enterprise SGP 1.0 (D1 + KV + Fail-Closed Billing)
import { PLAN_IDS, sanitizePlanId, getPlanEntitlements, checkQuota } from "../../core/packages/entitlements.js";

const CACHE_TTL_MS = 15000;
const PLAN_PRICE_MAP = {
  [PLAN_IDS.SANDBOX_FREE]: 0,
  [PLAN_IDS.STARTER_199]: 199,
  [PLAN_IDS.COMPLIANCE_249]: 249,
  [PLAN_IDS.PROFESSIONAL_649]: 649,
  [PLAN_IDS.ENTERPRISE_1500]: 1500,
  [PLAN_IDS.ENTERPRISE_1990]: 1990
};

export class TenantManager {
  constructor(env) {
    this.env = env;
    this.cache = new Map();
  }

  _getKv() {
    return this.env?.SAARE_VAULT_KV || this.env?.SAARE_KV_VAULT || null;
  }

  _normalizeId(tenantId) {
    if (!tenantId || typeof tenantId !== "string") return "";
    return tenantId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 32);
  }

  _getCached(cleanId) {
    const entry = this.cache.get(cleanId);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(cleanId);
      return null;
    }
    return entry.value;
  }

  _setCached(cleanId, value) {
    if (this.cache.size >= 200 && !this.cache.has(cleanId)) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(cleanId, {
      value,
      expiresAt: Date.now() + CACHE_TTL_MS
    });
  }

  _isSandboxTenant(cleanId, planId) {
    if (planId && planId !== PLAN_IDS.SANDBOX_FREE) {
      return false;
    }
    return (
      planId === PLAN_IDS.SANDBOX_FREE ||
      cleanId === "SANDBOX" ||
      cleanId === "SANDBOX_PUBLIC" ||
      cleanId.startsWith("SANDBOX_") ||
      cleanId.startsWith("SBX_") ||
      cleanId.startsWith("DEMO_")
    );
  }

  _buildTenantObject(cleanId, name, config = {}) {
    const safeCfg = config && typeof config === "object" ? config : {};
    const planId = sanitizePlanId(
      safeCfg.planId || safeCfg.plan_id || safeCfg.plan || PLAN_IDS.SANDBOX_FREE
    );
    const entitlements = getPlanEntitlements(planId);
    const isSandbox = this._isSandboxTenant(cleanId, planId);

    const rawScenarios = Array.isArray(safeCfg.activeScenarios)
      ? safeCfg.activeScenarios
      : Array.isArray(safeCfg.scenarios)
        ? safeCfg.scenarios
        : ["*"];

    const activeScenarios = rawScenarios
      .map((s) => String(s || "").trim())
      .filter(Boolean);

    const resolvedPriceEur = isSandbox
      ? 0
      : Number.isFinite(Number(safeCfg.priceEur))
        ? Number(safeCfg.priceEur)
        : (PLAN_PRICE_MAP[planId] ?? 0);

    return {
      tenantId: cleanId,
      tenant_id: cleanId,
      name:
        name ||
        (isSandbox
          ? `Entorno Sandbox (${cleanId})`
          : `OrganizaciÃ³n (${cleanId})`),
      plan_id: planId,
      planId,
      tier: isSandbox ? "SANDBOX" : safeCfg.tier || "ENTERPRISE",
      priceEur: resolvedPriceEur,
      expiresAt: isSandbox ? null : safeCfg.expiresAt || safeCfg.expires_at || null,
      status: String(safeCfg.status || "ACTIVE").toUpperCase(),
      createdAt: safeCfg.createdAt || safeCfg.created_at || new Date().toISOString(),
      vaultUri: `kv://saare-vault/tenants/${cleanId}_vault.jsonld`,
      quota: safeCfg.quota ?? entitlements.monthlyVerdicts,
      maxSeats: safeCfg.maxSeats ?? entitlements.maxSeats,
      activeScenarios: activeScenarios.length > 0 ? activeScenarios : ["*"]
    };
  }

  async _getCurrentMonthUsage(cleanId) {
    if (!this.env?.DB) return null;
    try {
      const period = new Date().toISOString().slice(0, 7);
      const row = await this.env.DB.prepare(
        "SELECT verdict_count FROM tenant_usage WHERE tenant_id = ? AND billing_period = ? LIMIT 1"
      )
        .bind(cleanId, period)
        .first();
      return row ? Number(row.verdict_count || 0) : null;
    } catch {
      return null;
    }
  }

  async registerTenant(tenantId, name, config = {}) {
    const cleanId = this._normalizeId(tenantId);
    if (!cleanId) {
      throw new Error("[TenantManager] tenantId invÃ¡lido o vacÃ­o.");
    }

    const tenantData = this._buildTenantObject(cleanId, name, config);
    this._setCached(cleanId, tenantData);

    if (this.env?.DB) {
      try {
        await this.env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS tenants (
            tenant_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            plan_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'ACTIVE',
            quota INTEGER NOT NULL DEFAULT 1000,
            expires_at TEXT,
            config_json TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          )
        `).run();

        await this.env.DB.prepare(`
          INSERT OR REPLACE INTO tenants (tenant_id, name, plan_id, status, quota, expires_at, config_json, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
          .bind(
            cleanId,
            tenantData.name,
            tenantData.planId,
            tenantData.status,
            tenantData.quota,
            tenantData.expiresAt,
            JSON.stringify(tenantData),
            tenantData.createdAt
          )
          .run();
      } catch (e) {
        console.warn("[TenantManager] Error persistiendo tenant en D1:", e.message);
      }
    }

    const kv = this._getKv();
    if (kv) {
      try {
        await kv.put(`tenant:${cleanId}`, JSON.stringify(tenantData));
      } catch (e) {
        console.warn("[TenantManager] Error guardando tenant en KV:", e.message);
      }
    }

    return tenantData;
  }

  async getTenant(tenantId) {
    const cleanId = this._normalizeId(tenantId);
    if (!cleanId) {
      return {
        tenantId: "",
        tenant_id: "",
        status: "UNPROVISIONED",
        planId: "NONE",
        activeScenarios: []
      };
    }

    const cached = this._getCached(cleanId);
    if (cached) {
      return cached;
    }

    if (this.env?.DB) {
      try {
        const row = await this.env.DB.prepare(
          "SELECT * FROM tenants WHERE tenant_id = ? LIMIT 1"
        )
          .bind(cleanId)
          .first();

        if (row) {
          let parsedConfig = {};
          if (row.config_json) {
            try {
              parsedConfig = JSON.parse(row.config_json);
            } catch {
              parsedConfig = {};
            }
          }
          const normalized = this._buildTenantObject(cleanId, row.name, {
            ...parsedConfig,
            planId: row.plan_id,
            status: row.status,
            quota: row.quota,
            expiresAt: row.expires_at,
            createdAt: row.created_at
          });
          this._setCached(cleanId, normalized);
          return normalized;
        }
      } catch (e) {
        console.warn("[TenantManager] Fallo de lectura D1:", e.message);
      }
    }

    const kv = this._getKv();
    if (kv) {
      try {
        const storedTenant = await kv.get(`tenant:${cleanId}`, "json");
        if (storedTenant) {
          const normalized = this._buildTenantObject(
            cleanId,
            storedTenant.name,
            storedTenant
          );
          this._setCached(cleanId, normalized);
          return normalized;
        }
      } catch (e) {
        console.warn("[TenantManager] Fallo de lectura KV:", e.message);
      }
    }

    if (this._isSandboxTenant(cleanId, PLAN_IDS.SANDBOX_FREE)) {
      const sandboxEnt = getPlanEntitlements(PLAN_IDS.SANDBOX_FREE);
      const sandboxTenant = this._buildTenantObject(cleanId, null, {
        planId: PLAN_IDS.SANDBOX_FREE,
        tier: "SANDBOX",
        priceEur: 0,
        expiresAt: null,
        quota: sandboxEnt.monthlyVerdicts,
        maxSeats: sandboxEnt.maxSeats
      });
      this._setCached(cleanId, sandboxTenant);
      return sandboxTenant;
    }

    return {
      tenantId: cleanId,
      tenant_id: cleanId,
      status: "UNPROVISIONED",
      planId: "NONE",
      activeScenarios: []
    };
  }

  async validateAccess(tenantId, scenarioId) {
    try {
      const tenant = await this.getTenant(tenantId);

      if (!tenant.tenantId || tenant.status === "UNPROVISIONED") {
        return {
          allowed: false,
          code: "TENANT_UNPROVISIONED",
          reason: `El Tenant ${tenant.tenantId || "(vacÃ­o)"} no estÃ¡ aprovisionado. Complete la suscripciÃ³n en saare.es.`
        };
      }

      if (tenant.status !== "ACTIVE") {
        return {
          allowed: false,
          code: "TENANT_INACTIVE",
          reason: `El Tenant ${tenant.tenantId} no se encuentra activo (Estado actual: ${tenant.status}).`
        };
      }

      const isSandbox = this._isSandboxTenant(tenant.tenantId, tenant.planId);
      if (!isSandbox && tenant.expiresAt) {
        const expirationDate = new Date(tenant.expiresAt);
        if (!Number.isNaN(expirationDate.getTime()) && expirationDate < new Date()) {
          return {
            allowed: false,
            code: "SUBSCRIPTION_EXPIRED",
            reason: `La suscripciÃ³n del Tenant ${tenant.tenantId} expirÃ³ el ${expirationDate.toISOString()}.`
          };
        }
      }

      const monthlyUsage = await this._getCurrentMonthUsage(tenant.tenantId);
      if (monthlyUsage !== null) {
        const quotaStatus = checkQuota(tenant.planId, monthlyUsage, tenant.quota);
        if (!quotaStatus.allowed) {
          return {
            allowed: false,
            code: "MONTHLY_QUOTA_EXCEEDED",
            reason: `Cuota mensual agotada para el Tenant ${tenant.tenantId} (${quotaStatus.used}/${quotaStatus.limit}).`
          };
        }
      }

      const cleanScenario = String(scenarioId || "").trim();
      const scenarios = tenant.activeScenarios || [];
      const hasDirectAccess = !cleanScenario || scenarios.includes(cleanScenario);
      const hasGlobalAccess = scenarios.includes("*");

      if (!hasDirectAccess && !hasGlobalAccess) {
        return {
          allowed: false,
          code: "SCENARIO_NOT_ALLOWED",
          reason: `Escenario ${cleanScenario} no habilitado por contrato para el Tenant ${tenant.tenantId}.`
        };
      }

      return { allowed: true, tenant };
    } catch (error) {
      return { allowed: false, code: "VALIDATION_ERROR", reason: error.message };
    }
  }
}

export default TenantManager;