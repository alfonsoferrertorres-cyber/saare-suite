// control-plane/src/api/services/tenantIsolation.js
// Adaptador HTTP/Worker de aislamiento multitenant sobre @saare/tenant-context

import {
  normalizeTenantId,
  resolveTenantContext,
  runWithTenantContext
} from "@saare/tenant-context";

export function normalizeTenantCode(rawTenant = "") {
  const normalized = normalizeTenantId(rawTenant || "", { maxLength: 32 });
  return /^[A-Z0-9_-]{2,32}$/.test(normalized) ? normalized : "";
}

export function resolveConfiguredDefaultTenant(env = {}) {
  return normalizeTenantCode(env?.DEFAULT_TENANT || "");
}

export function resolveTargetTenant({
  isGlobalAdmin = false,
  boundTenant = "",
  requestedTenant = "",
  fallbackTenant = ""
} = {}) {
  const cleanBound = normalizeTenantCode(boundTenant || "");
  const cleanRequested = normalizeTenantCode(requestedTenant || "");
  const cleanFallback = normalizeTenantCode(fallbackTenant || "");

  if (cleanBound && cleanRequested && cleanBound !== cleanRequested && !isGlobalAdmin) {
    return {
      conflict: true,
      conflictReason: "TOKEN_TENANT_MISMATCH",
      boundTenant: cleanBound,
      requestedTenant: cleanRequested,
      tenantId: ""
    };
  }

  if (isGlobalAdmin) {
    return {
      conflict: false,
      conflictReason: null,
      boundTenant: cleanBound || null,
      requestedTenant: cleanRequested || null,
      tenantId: cleanRequested || cleanBound || cleanFallback
    };
  }

  return {
    conflict: false,
    conflictReason: null,
    boundTenant: cleanBound || null,
    requestedTenant: cleanRequested || null,
    tenantId: cleanBound || cleanRequested || cleanFallback
  };
}

export function assertTenantScope({
  headerTenant = "",
  bodyTenant = "",
  boundTenant = "",
  isGlobalAdmin = false,
  requestedTenant = "",
  fallbackTenant = "",
  requireTenant = true
} = {}) {
  const cleanHeader = normalizeTenantCode(headerTenant || "");
  const cleanBody = normalizeTenantCode(bodyTenant || "");
  const cleanBound = normalizeTenantCode(boundTenant || "");

  if (cleanHeader && cleanBody && cleanHeader !== cleanBody) {
    return {
      ok: false,
      code: "TENANT_CONFLICT",
      httpStatus: 403,
      conflictReason: "HEADER_BODY_TENANT_MISMATCH",
      headerTenant: cleanHeader,
      bodyTenant: cleanBody,
      boundTenant: cleanBound || null,
      requestedTenant: cleanHeader || cleanBody,
      tenantId: ""
    };
  }

  if (cleanBound && cleanHeader && cleanHeader !== cleanBound && !isGlobalAdmin) {
    return {
      ok: false,
      code: "TENANT_CONFLICT",
      httpStatus: 403,
      conflictReason: "TOKEN_TENANT_MISMATCH",
      headerTenant: cleanHeader,
      bodyTenant: cleanBody || null,
      boundTenant: cleanBound,
      requestedTenant: cleanHeader,
      tenantId: ""
    };
  }

  if (cleanBound && cleanBody && cleanBody !== cleanBound && !isGlobalAdmin) {
    return {
      ok: false,
      code: "TENANT_CONFLICT",
      httpStatus: 403,
      conflictReason: "TOKEN_TENANT_MISMATCH",
      headerTenant: cleanHeader || null,
      bodyTenant: cleanBody,
      boundTenant: cleanBound,
      requestedTenant: cleanBody,
      tenantId: ""
    };
  }

  const effectiveRequested =
    cleanHeader || cleanBody || normalizeTenantCode(requestedTenant || "");
  const resolved = resolveTargetTenant({
    isGlobalAdmin,
    boundTenant: cleanBound,
    requestedTenant: effectiveRequested,
    fallbackTenant
  });

  if (resolved.conflict) {
    return {
      ok: false,
      code: "TENANT_CONFLICT",
      httpStatus: 403,
      conflictReason: resolved.conflictReason || "TOKEN_TENANT_MISMATCH",
      headerTenant: cleanHeader || null,
      bodyTenant: cleanBody || null,
      boundTenant: resolved.boundTenant,
      requestedTenant: resolved.requestedTenant,
      tenantId: ""
    };
  }

  if (requireTenant && !resolved.tenantId) {
    return {
      ok: false,
      code: "TENANT_REQUIRED",
      httpStatus: 400,
      conflictReason: null,
      headerTenant: cleanHeader || null,
      bodyTenant: cleanBody || null,
      boundTenant: cleanBound || null,
      requestedTenant: effectiveRequested || null,
      tenantId: ""
    };
  }

  return {
    ok: true,
    code: "TENANT_RESOLVED",
    httpStatus: 200,
    conflictReason: null,
    headerTenant: cleanHeader || null,
    bodyTenant: cleanBody || null,
    boundTenant: cleanBound || null,
    requestedTenant: effectiveRequested || null,
    tenantId: resolved.tenantId
  };
}

export function buildTenantExecutionContext(
  scopeResult,
  { traceId, actorId = null, metadata = {} } = {}
) {
  const cleanTenant = normalizeTenantCode(scopeResult?.tenantId || "");
  if (!cleanTenant) {
    throw new Error("TENANT_REQUIRED: No se puede construir contexto sin tenantId.");
  }
  return resolveTenantContext({
    tenantId: cleanTenant,
    traceId,
    actorId,
    metadata: {
      ...metadata,
      boundTenant: scopeResult?.boundTenant || null,
      requestedTenant: scopeResult?.requestedTenant || null
    }
  });
}

export function withTenantScope(scopeResult, fn, options = {}) {
  const ctx = buildTenantExecutionContext(scopeResult, options);
  return runWithTenantContext(ctx, () => fn(ctx));
}

export default assertTenantScope;