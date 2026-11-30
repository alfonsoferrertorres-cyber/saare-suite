// worker-configuration.d.ts — Tipado mínimo para bindings de Cloudflare Worker (si aplica)
interface Env {
  CONTROL_PLANE_URL: string;
  API_BASE_URL: string;
  SAARE_TRUST_ANCHOR: string;
  SAARE_DEFAULT_TENANT: string;
  SAARE_DEFAULT_ROLE: string;
  SAARE_SAFE_CREATIVE_ID?: string;
}