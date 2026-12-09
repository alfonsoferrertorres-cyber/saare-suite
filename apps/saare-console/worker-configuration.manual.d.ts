// Definiciones manuales complementarias para entornos locales / CI sin `wrangler types`.
// Las variables VITE_* de entorno en cliente se declaran en `vite-env.d.ts`.

export interface WorkerRuntimeBindings {
  SAARE_ENV?: string;
  CONTROL_PLANE_URL?: string;
  API_BASE_URL?: string;
  SAARE_TRUST_ANCHOR?: string;
  SAARE_TELEMETRY_ENDPOINT?: string;
  SAARE_TELEMETRY_API_KEY?: string;
  SAARE_AUDIT_STORE?: KVNamespace;
  SAARE_DB?: D1Database;
}

export type ManualWorkerEnv = WorkerRuntimeBindings;