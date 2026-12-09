// saare-console/src/config/grcMasterMatrix.js
import rawMatrix from './saare_grc_master_matrix_v1.json';

export const GRC_MASTER_MATRIX = Object.freeze({
  standard: rawMatrix.standard || 'SAARE-GRC-MASTER-MATRIX',
  governanceVersion: rawMatrix.governanceVersion || '1.0.0',
  consultantWorkflow: Object.freeze({
    merkleBatchRequiredForGrantExport: Boolean(
      rawMatrix?.consultantWorkflow?.merkleBatchRequiredForGrantExport ?? true
    )
  }),
  legalGovernance: Object.freeze({
    frameworks: Object.freeze([...(rawMatrix?.legalGovernance?.frameworks || [])])
  }),
  controls: Object.freeze(
    (rawMatrix?.controls || []).map((ctrl) =>
      Object.freeze({
        ...ctrl,
        mappings: Object.freeze({ ...(ctrl.mappings || {}) }),
        requiredEvidence: Object.freeze([...(ctrl.requiredEvidence || [])])
      })
    )
  )
});

export function evaluateControlReadiness(control, context = {}) {
  const {
    hasActivePolicies = false,
    hasActiveDlp = false,
    isFailClosed = false,
    hasAuditHistory = false,
    hasMerkleSeal = false
  } = context;

  switch (control?.controlId) {
    case 'SAARE-GRC-01':
      return hasActivePolicies ? 'VERIFICADO' : 'PENDIENTE_POLITICA';
    case 'SAARE-GRC-02':
      return hasActiveDlp ? 'VERIFICADO' : 'PENDIENTE_DLP';
    case 'SAARE-GRC-03':
      return isFailClosed ? 'VERIFICADO' : 'REVISAR_PEP';
    case 'SAARE-GRC-04':
      return hasAuditHistory ? 'VERIFICADO' : 'SIN_TRAZAS';
    case 'SAARE-GRC-05':
      return hasMerkleSeal ? 'VERIFICADO' : 'REQUIERE_SELLO_MERKLE';
    default:
      return 'EN_REVISION';
  }
}

export default GRC_MASTER_MATRIX;