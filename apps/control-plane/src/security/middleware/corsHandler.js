// control-plane/src/security/middleware/corsHandler.js â€” Manejador de Cabeceras CORS Enterprise (SGP 1.0)

const ALLOWED_HEADERS = ["Content-Type",
  "Authorization",
  "Accept",
  "x-saare-spec",
  "x-saare-tenant",
  "x-saare-user",
  "x-saare-role",
  "x-saare-plan",
  "x-saare-provider",
  "x-saare-profile",
  "x-saare-browser-profile",
  "x-saare-client-profile",
  "x-saare-profile-email",
  "x-saare-signature",
  "x-saare-credential-proof",
  "x-saare-node-id", "X-API-Key", "x-saare-api-key", "x-saare-sanitization-mode", "x-saare-role", "x-saare-conversation-id", "x-saare-upstream-hash"];

const EXPOSED_HEADERS = [
  "X-Saare-Permit",
  "X-SAARE-Verdict",
  "X-SAARE-Proof-Status",
  "X-SAARE-Latency-Ms",
  "X-SAARE-Spec",
  "X-SAARE-Tenant",
  "X-SAARE-Browser-Profile",
  "X-SAARE-Client-Profile",
  "X-SAARE-Witness-Tag",
  "X-SAARE-Provider",
  "X-SAARE-MS3V-Hash",
  "X-SAARE-MS3V-Timestamp",
  "x-saare-spec"
];

export const DEFAULT_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": ALLOWED_HEADERS.join(", "),
  "Access-Control-Expose-Headers": EXPOSED_HEADERS.join(", "),
  "Access-Control-Max-Age": "86400"
};

function sanitizeOrigin(rawOrigin) {
  if (!rawOrigin || typeof rawOrigin !== "string") return "*";
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed === "null" || /[\r\n]/.test(trimmed)) return "*";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
    return "*";
  } catch {
    return "*";
  }
}

export function handleCors(request) {
  const safeOrigin = sanitizeOrigin(request?.headers?.get("Origin") || "");
  const corsHeaders = {
    ...DEFAULT_CORS_HEADERS,
    "Access-Control-Allow-Origin": safeOrigin,
    ...(safeOrigin !== "*" ? { Vary: "Origin" } : {})
  };

  return {
    corsHeaders,
    preflightResponse: () =>
      new Response(null, {
        status: 204,
        headers: corsHeaders
      })
  };
}

export default handleCors;
