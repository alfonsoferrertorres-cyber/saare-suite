// saare-console/src/config/grcMasterMatrix.js
import rawMatrix from './saare_grc_master_matrix_v1.json';

export const CONTROL_READINESS_STATUS = Object.freeze({
  VERIFIED: 'VERIFICADO',
  PENDING_POLICY: 'PENDIENTE_POLITICA',
  PENDING_DLP: 'PENDIENTE_DLP',
  REVIEW_PEP: 'REVISAR_PEP',
  NO_TRACES: 'SIN_TRAZAS',
  REQUIRES_MERKLE_SEAL: 'REQUIERE_SELLO_MERKLE',
  IN_REVIEW: 'EN_REVISION'
});

const safeRaw = rawMatrix && typeof rawMatrix === 'object' ? rawMatrix : {};
const safeWorkflow =
  safeRaw.consultantWorkflow && typeof safeRaw.consultantWorkflow === 'object'
    ? safeRaw.consultantWorkflow
    : {};
const safeLegal =
  safeRaw.legalGovernance && typeof safeRaw.legalGovernance === 'object'
    ? safeRaw.legalGovernance
    : {};
const safeFrameworks = Array.isArray(safeLegal.frameworks) ? safeLegal.frameworks : [];
const safeControls = Array.isArray(safeRaw.controls) ? safeRaw.controls : [];

export const GRC_MASTER_MATRIX = Object.freeze({
  standard: String(safeRaw.standard || 'SAARE-GRC-MASTER-MATRIX'),
  governanceVersion: String(safeRaw.governanceVersion || '1.0.0'),
  consultantWorkflow: Object.freeze({
    merkleBatchRequiredForGrantExport: Boolean(
      safeWorkflow.merkleBatchRequiredForGrantExport ?? true
    )
  }),
  legalGovernance: Object.freeze({
    frameworks: Object.freeze([...safeFrameworks])
  }),
  controls: Object.freeze(
    safeControls
      .filter((ctrl) => ctrl && typeof ctrl === 'object')
      .map((ctrl) => {
        const rawMappings =
          ctrl.mappings && typeof ctrl.mappings === 'object' ? ctrl.mappings : {};
        const frozenMappings = Object.freeze(
          Object.fromEntries(
            Object.entries(rawMappings).map(([key, val]) => [
              key,
              Object.freeze(Array.isArray(val) ? [...val] : [])
            ])
          )
        );
        const rawEvidence = Array.isArray(ctrl.requiredEvidence) ? ctrl.requiredEvidence : [];

        return Object.freeze({
          ...ctrl,
          mappings: frozenMappings,
          requiredEvidence: Object.freeze([...rawEvidence])
        });
      })
  )
});

export function evaluateControlReadiness(control, context = {}) {
  const {
    hasActivePolicies = false,
    hasActiveDlp = false,
    isFailClosed = false,
    hasAuditHistory = false,
    hasMerkleSeal = false
  } = context && typeof context === 'object' ? context : {};

  switch (control?.controlId) {
    case 'SAARE-GRC-01':
      return hasActivePolicies
        ? CONTROL_READINESS_STATUS.VERIFIED
        : CONTROL_READINESS_STATUS.PENDING_POLICY;
    case 'SAARE-GRC-02':
      return hasActiveDlp
        ? CONTROL_READINESS_STATUS.VERIFIED
        : CONTROL_READINESS_STATUS.PENDING_DLP;
    case 'SAARE-GRC-03':
      return isFailClosed
        ? CONTROL_READINESS_STATUS.VERIFIED
        : CONTROL_READINESS_STATUS.REVIEW_PEP;
    case 'SAARE-GRC-04':
      return hasAuditHistory
        ? CONTROL_READINESS_STATUS.VERIFIED
        : CONTROL_READINESS_STATUS.NO_TRACES;
    case 'SAARE-GRC-05':
      return hasMerkleSeal
        ? CONTROL_READINESS_STATUS.VERIFIED
        : CONTROL_READINESS_STATUS.REQUIRES_MERKLE_SEAL;
    default:
      return CONTROL_READINESS_STATUS.IN_REVIEW;
  }
}

export default GRC_MASTER_MATRIX;