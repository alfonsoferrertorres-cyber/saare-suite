/// <reference types="vite/client" />

export interface ImportMetaEnv {
  readonly VITE_SPEC_VERSION?: string;
  readonly VITE_SGP_VERSION?: string;
  readonly VITE_SAARE_SPEC_VERSION?: string;
  readonly VITE_SGP_PROTOCOL_VERSION?: string;
  readonly VITE_CONTROL_PLANE_URL?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_LOCAL_SIDECAR_URL?: string;
  readonly VITE_LOOPBACK_PROXY_URL?: string;
  readonly VITE_AUDIT_SEAL_ENDPOINT?: string;
  readonly VITE_SAARE_TRUST_ANCHOR?: string;
  readonly VITE_SAARE_SAFE_CREATIVE_ID?: string;
  readonly VITE_LLM_MILESTONE_RPI?: string;
  readonly VITE_EXPEDIENTE_MASTER?: string;
  readonly VITE_EXPEDIENTE_AUDIT?: string;
  readonly VITE_SAARE_MASTER_HASH?: string;
  readonly VITE_EVIDENCE_LOGS_PATH?: string;
  readonly VITE_SAARE_DEFAULT_TENANT?: string;
  readonly VITE_SAARE_DEFAULT_USER?: string;
  readonly VITE_SAARE_DEFAULT_ROLE?: string;
  readonly VITE_SAARE_ALLOWED_DOMAINS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}