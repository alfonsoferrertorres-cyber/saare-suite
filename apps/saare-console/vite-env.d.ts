/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SAARE_SPEC_VERSION?: string;
  readonly VITE_DEFAULT_ORGANISMO_ID?: string;
  readonly VITE_DEFAULT_SYSTEM_ID?: string;
  readonly VITE_CONTROL_PLANE_URL?: string;
  readonly VITE_SAARE_API_BASE_URL?: string;
  readonly VITE_SAARE_CONSOLE_ORIGIN?: string;
  readonly VITE_SAARE_DEFAULT_TENANT?: string;
  readonly VITE_SAARE_DEFAULT_USER?: string;
  readonly VITE_SAARE_DEFAULT_ROLE?: string;
  readonly VITE_SAARE_TRUST_ANCHOR?: string;
  readonly VITE_SAARE_REQUIRE_PROVENANCE?: string;
  readonly VITE_SAARE_ALLOW_UNSIGNED_DEV?: string;
  readonly VITE_SAARE_STRICT_SIGNATURE_MODE?: string;
  readonly VITE_SAARE_TELEMETRY_ENDPOINT?: string;
  readonly VITE_SAARE_TELEMETRY_API_KEY?: string;
  readonly VITE_SAARE_TELEMETRY_MODE?: string;
  readonly VITE_SAARE_TELEMETRY_INGEST_URL?: string;
  readonly VITE_SAARE_TELEMETRY_TOKEN?: string;
  readonly VITE_SAARE_TELEMETRY_SAMPLE_RATE?: string;
  readonly VITE_SAARE_TELEMETRY_ENABLED?: string;
  readonly VITE_SAARE_TELEMETRY_DEBUG?: string;
  readonly VITE_SAARE_TELEMETRY_BATCH_SIZE?: string;
  readonly VITE_SAARE_TELEMETRY_FLUSH_MS?: string;
  readonly VITE_SAARE_TELEMETRY_MAX_QUEUE?: string;
  readonly VITE_SAARE_TELEMETRY_MAX_RETRY?: string;
  readonly VITE_SAARE_TELEMETRY_TIMEOUT_MS?: string;
  readonly VITE_SAARE_TELEMETRY_RETRY_BASE_MS?: string;
  readonly VITE_SAARE_TELEMETRY_RETRY_MAX_MS?: string;
  readonly VITE_SAARE_TELEMETRY_ALLOW_DEGRADED?: string;
  readonly VITE_SAARE_TELEMETRY_REDACT_PII?: string;
  readonly VITE_SAARE_TELEMETRY_ENVIRONMENT?: string;
  readonly VITE_SAARE_TELEMETRY_RELEASE?: string;
  readonly VITE_SAARE_TELEMETRY_SERVICE_NAME?: string;
  readonly VITE_SAARE_TELEMETRY_TENANT_HEADER?: string;
  readonly VITE_SAARE_TELEMETRY_REQUEST_ID_HEADER?: string;
  readonly VITE_SAARE_TELEMETRY_TRACE_HEADER?: string;
  readonly VITE_SAARE_TELEMETRY_CORRELATION_HEADER?: string;
  readonly VITE_SAARE_TELEMETRY_SIGNATURE_HEADER?: string;
  readonly VITE_SAARE_TELEMETRY_TIMESTAMP_HEADER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}