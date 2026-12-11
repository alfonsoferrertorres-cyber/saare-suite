// Registro central de enrutado de módulos para saare-console
export const API_ENDPOINTS = {
  baseUrl: import.meta.env.VITE_API_BASE_URL || "https://api.saare.es/api/v1",
  controlPlaneUrl: import.meta.env.VITE_CONTROL_PLANE_URL || "https://api.saare.es",
  vaultAnchor: import.meta.env.VITE_SAARE_TRUST_ANCHOR || "https://vault.saare.es",
  evidencePath: import.meta.env.VITE_EVIDENCE_LOGS_PATH || "/evidences",
};

export const MODULE_ROUTES = {
  workspacePackages: [
    "@saare/tenant-context",
    "@saare/entitlements",
    "@saare/boundary-validator",
    "@saare/audit-ledger",
    "@saare/ai-orchestrator",
  ],
  controlPlaneApiModules: [
    "database",
    "merkle-eidas",
    "saare-core-control",
    "saare-custody",
    "shamir-custody",
    "saare-l7-engine",
    "saare-edge-agent",
  ],
};
