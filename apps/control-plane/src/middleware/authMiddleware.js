// apps/control-plane/src/middleware/authMiddleware.js — Autenticación JWT HS256 y API Keys S.A.A.R.E.

export function sanitizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function normalizeTenantKey(rawTenant) {
  if (!rawTenant || typeof rawTenant !== "string") return "";
  return rawTenant
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 32);
}

function base64UrlEncode(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(str) {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4;
  if (pad) {
    if (pad === 1) {
      throw new Error("[AUTH_ERROR] Cadena Base64URL con longitud o formato inválido");
    }
    base64 += "=".repeat(4 - pad);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class AuthMiddleware {
  constructor(jwtSecret = "", env = null) {
    this.jwtSecret = jwtSecret || env?.JWT_SECRET || "";
    this.env = env;
    this.roleMapping = {
      "saare-ciso-group": "CISO_ADMIN",
      "saare-secops-group": "CISO_SECOPS_LEVEL_3",
      "saare-grc-group": "DPO_GRC_LEVEL_2",
      "saare-exec-group": "BOARD_EXECUTIVE_LEVEL_1"
    };
  }

  _resolveSecret(envOverride = null) {
    const secret = envOverride?.JWT_SECRET || this.env?.JWT_SECRET || this.jwtSecret;
    if (!secret || typeof secret !== "string" || secret.length < 16) {
      throw new Error("[AUTH_ERROR] Secreto JWT no configurado o inseguro");
    }
    return secret;
  }

  _resolveKv(runtimeEnv) {
    return runtimeEnv?.SAARE_VAULT_KV || runtimeEnv?.SAARE_KV_VAULT || null;
  }

  async signToken(payload, expiresInSeconds = 86400) {
    const secret = this._resolveSecret(this.env);
    const header = { alg: "HS256", typ: "JWT" };
    const now = Math.floor(Date.now() / 1000);
    const normalizedTenant = normalizeTenantKey(payload?.tenantId || payload?.tenant_id || "");

    const fullPayload = {
      ...payload,
      tenantId: normalizedTenant || null,
      iat: now,
      exp: now + expiresInSeconds,
      iss: "saare-control-plane"
    };

    const encoder = new TextEncoder();
    const headerB64 = base64UrlEncode(encoder.encode(JSON.stringify(header)));
    const payloadB64 = base64UrlEncode(encoder.encode(JSON.stringify(fullPayload)));
    const dataToSign = encoder.encode(`${headerB64}.${payloadB64}`);

    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );

    const signatureBuffer = await crypto.subtle.sign("HMAC", key, dataToSign);
    const signatureB64 = base64UrlEncode(signatureBuffer);

    return `${headerB64}.${payloadB64}.${signatureB64}`;
  }

  async verifyAndDecodeToken(token, envOverride = null) {
    if (!token) {
      throw new Error("[AUTH_ERROR] Token o API Key no proporcionada");
    }

    const cleanToken = String(token).replace(/^Bearer\s+/i, "").trim();

    if (!cleanToken) {
      throw new Error("[AUTH_ERROR] Token o API Key vacío");
    }

    const runtimeEnv = envOverride || this.env;

    if (cleanToken.startsWith("sk_saare_")) {
      const kv = this._resolveKv(runtimeEnv);
      let resolvedTenant = "";
      let resolvedBrowserProfile = null;
      let resolvedClientProfile = null;
      let resolvedPlan = "SANDBOX_FREE";
      const resolvedRole = "TENANT_ADMIN";
      let resolvedStatus = "ACTIVE";

      if (kv) {
        try {
          const mappedTenant = await kv.get(`token_tenant:${cleanToken}`);
          if (mappedTenant) {
            resolvedTenant = normalizeTenantKey(mappedTenant);
          }
          const mappedProfile = await kv.get(`token_profile:${cleanToken}`);
          if (mappedProfile) {
            resolvedBrowserProfile = mappedProfile;
            resolvedClientProfile = mappedProfile;
          }
          if (resolvedTenant) {
            const meta = await kv.get(`tenant_meta:${resolvedTenant}`, "json");
            if (meta && typeof meta === "object") {
              if (meta.planId) resolvedPlan = meta.planId;
              if (meta.status) resolvedStatus = meta.status;
            }
          }
        } catch (err) {
          throw new Error(`[AUTH_ERROR] Error verificando API Key en KV: ${err.message}`);
        }
      }

      if (!resolvedTenant) {
        throw new Error("[AUTH_ERROR] API Key no reconocida o no vinculada a un tenant");
      }

      if (runtimeEnv?.DB) {
        try {
          const row = await runtimeEnv.DB.prepare(
            "SELECT tenant_id, plan_id, status FROM tenants WHERE tenant_id = ? LIMIT 1"
          )
            .bind(resolvedTenant)
            .first();
          if (row) {
            resolvedPlan = row.plan_id || resolvedPlan;
            resolvedStatus = row.status || resolvedStatus;
          }
        } catch {
          // Si la tabla aún no existe, se mantiene la metadata resuelta en KV
        }
      }

      if (String(resolvedStatus).toUpperCase() !== "ACTIVE") {
        throw new Error(`[AUTH_ERROR] Tenant en estado ${resolvedStatus}`);
      }

      return {
        sub: `apikey:${resolvedTenant}`,
        email: "",
        tenantId: resolvedTenant,
        browserProfile: resolvedBrowserProfile,
        clientProfile: resolvedClientProfile,
        role: resolvedRole,
        planId: resolvedPlan,
        isApiKey: true,
        isMasterLogin: false,
        unrestrictedAccess: false
      };
    }

    const parts = cleanToken.split(".");
    if (parts.length !== 3) {
      throw new Error("[AUTH_ERROR] Estructura JWT no válida");
    }

    const [headerB64, payloadB64, signatureB64] = parts;

    let header;
    try {
      header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
    } catch {
      throw new Error("[AUTH_ERROR] Cabecera JWT inválida");
    }

    if (header?.alg !== "HS256") {
      throw new Error(`[AUTH_ERROR] Algoritmo JWT no permitido: ${header?.alg || "desconocido"}`);
    }

    const secret = this._resolveSecret(runtimeEnv);
    const encoder = new TextEncoder();
    const dataToVerify = encoder.encode(`${headerB64}.${payloadB64}`);

    let isValidSignature = false;
    try {
      const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"]
      );

      const signatureBytes = base64UrlDecode(signatureB64);
      isValidSignature = await crypto.subtle.verify(
        "HMAC",
        key,
        signatureBytes,
        dataToVerify
      );
    } catch (err) {
      throw new Error(`[AUTH_ERROR] Error al verificar la firma criptográfica: ${err.message}`);
    }

    if (!isValidSignature) {
      throw new Error("[AUTH_ERROR] Firma JWT inválida o manipulada");
    }

    let payload;
    try {
      const payloadBytes = base64UrlDecode(payloadB64);
      payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    } catch {
      throw new Error("[AUTH_ERROR] Imposible decodificar o parsear el JSON del payload");
    }

    if (!payload || typeof payload !== "object") {
      throw new Error("[AUTH_ERROR] Payload JWT inválido");
    }

    const nowSec = Date.now() / 1000;
    if (typeof payload.nbf === "number" && nowSec < payload.nbf - 5) {
      throw new Error("[AUTH_ERROR] Token JWT aún no válido");
    }

    if (typeof payload.exp === "number" && nowSec >= payload.exp + 5) {
      throw new Error("[AUTH_ERROR] Token JWT expirado");
    }

    if (payload.iss && payload.iss !== "saare-control-plane") {
      throw new Error("[AUTH_ERROR] Emisor JWT no autorizado");
    }

    const userGroups = Array.isArray(payload.groups) ? payload.groups : [];
    let assignedRole = payload.role || "OPERATIONAL_AGENT_USER";

    for (const group of userGroups) {
      if (this.roleMapping[group]) {
        assignedRole = this.roleMapping[group];
        break;
      }
    }

    const normalizedTenant = normalizeTenantKey(payload.tenantId || payload.tenant_id || "");

    return {
      sub: payload.sub || payload.email || "",
      email: sanitizeEmail(payload.email || payload.sub || ""),
      tenantId: normalizedTenant || null,
      browserProfile: payload.browserProfile || null,
      clientProfile: payload.clientProfile || null,
      role: assignedRole,
      planId: payload.planId || null,
      isApiKey: false,
      isMasterLogin: Boolean(payload.isMasterLogin),
      unrestrictedAccess: Boolean(payload.unrestrictedAccess || payload.isMasterTest)
    };
  }
}

export default AuthMiddleware;