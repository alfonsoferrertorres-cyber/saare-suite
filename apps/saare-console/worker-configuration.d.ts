// Configuración de tipos para Cloudflare Workers / Pages (`wrangler types`)
// Ejecuta `npm run cf:types` para regenerar este archivo desde `wrangler.toml`.

declare namespace Cloudflare {
  interface Env {
    SAARE_ENV?: string;
    CONTROL_PLANE_URL?: string;
    API_BASE_URL?: string;
    SAARE_TRUST_ANCHOR?: string;
    SAARE_TELEMETRY_ENDPOINT?: string;
    SAARE_TELEMETRY_API_KEY?: string;
    SAARE_AUDIT_STORE?: KVNamespace;
    SAARE_DB?: D1Database;
  }
}

interface Env extends Cloudflare.Env {}