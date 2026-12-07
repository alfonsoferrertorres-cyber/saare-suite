import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

const tenantStorage = new AsyncLocalStorage();

export function normalizeTenantId(rawTenant) {
  if (typeof rawTenant !== "string") return null;
  const cleaned = rawTenant.trim().toUpperCase();
  return /^[A-Z0-9_-]{2,64}$/.test(cleaned) ? cleaned : null;
}

export function resolveTenantContext({
  headerTenant,
  bodyTenant,
  jwtTenant,
  traceId,
  actorId = "anonymous",
  timestampUtc = new Date().toISOString()
}) {
  const normHeader = normalizeTenantId(headerTenant);
  const normBody = normalizeTenantId(bodyTenant);
  const normJwt = normalizeTenantId(jwtTenant);

  if (!normHeader && !normJwt) {
    return {
      ok: false,
      statusCode: 400,
      error: "MISSING_TENANT_CONTEXT",
      message: "Falta el identificador de inquilino (x-saare-tenant o claim de token)."
    };
  }

  if (normHeader && normJwt && normHeader !== normJwt) {
    return {
      ok: false,
      statusCode: 403,
      error: "TENANT_JWT_MISMATCH",
      message: `Conflicto entre cabecera (${normHeader}) y token (${normJwt}).`
    };
  }

  const effectiveTenant = normJwt || normHeader;

  if (normBody && normBody !== effectiveTenant) {
    return {
      ok: false,
      statusCode: 403,
      error: "TENANT_BODY_MISMATCH",
      message: `Conflicto de tenant: cabecera/sesión (${effectiveTenant}) vs payload (${normBody}).`
    };
  }

  return {
    ok: true,
    context: {
      tenantId: effectiveTenant,
      traceId: typeof traceId === "string" && traceId.trim() ? traceId.trim() : randomUUID(),
      actorId,
      timestampUtc
    }
  };
}

export function runWithTenantContext(context, fn) {
  return tenantStorage.run(context, fn);
}

export function getTenantContext() {
  return tenantStorage.getStore() || null;
}

export function requireTenantContext() {
  const ctx = tenantStorage.getStore();
  if (!ctx || !ctx.tenantId) {
    throw new Error("TENANT_CONTEXT_UNAVAILABLE: Se requiere un contexto de inquilino activo.");
  }
  return ctx;
}