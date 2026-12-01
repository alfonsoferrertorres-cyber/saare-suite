// control-plane/src/services/tenantIsolation.js
// Aislamiento multitenant determinista y validación de conflictos en Capa 7 (S.A.A.R.E. / SGP 1.0)

export function normalizeTenantCode(rawTenant = "") {
  return String(rawTenant || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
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

  const effectiveRequested = cleanHeader || cleanBody || normalizeTenantCode(requestedTenant || "");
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