// saare-console/src/utils/subsidies.js

export const GRANT_TYPES = {
  KIT_CONSULTING: 'KIT_CONSULTING',
  KIT_DIGITAL: 'KIT_DIGITAL',
  CDTI_NEOTEC: 'CDTI_NEOTEC',
  INCIBE_CIBER: 'INCIBE_CIBER',
  IMPULSO_IA: 'IMPULSO_IA',
  GENERAL_SUBSIDY: 'GENERAL_SUBSIDY'
};

export const DEFAULT_GRANT_METADATA = {
  grantType: GRANT_TYPES.KIT_CONSULTING,
  dossierId: '',
  complianceStatus: 'PENDING',
  dnshCompliant: true,
  filesIncluded: [],
  generatedAt: new Date().toISOString()
};

/**
 * Valida la estructura b├ísica de los metadatos de subvenci├│n.
 * @param {Object} metadata
 * @returns {boolean}
 */
export function validateGrantMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return false;
  return Boolean(
    metadata.grantType &&
      String(metadata.dossierId || '').trim().length > 0
  );
}

/**
 * Construye una declaraci├│n DNSH (Do No Significant Harm) a partir de los datos
 * suministrados por el tenant o la sesi├│n sin rellenar m├®tricas ficticias.
 * @param {string} tenantId
 * @param {Object} options
 * @returns {Object}
 */
export function generateDnshStatement(tenantId = '', options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  return {
    tenantId: String(tenantId || '').trim(),
    timestamp: new Date().toISOString(),
    dnshPrinciple: opts.dnshPrinciple || 'COMPLIANT_NO_SIGNIFICANT_HARM',
    architecture: String(opts.architecture || '').trim(),
    energyEfficiency: String(opts.energyEfficiency || '').trim()
  };
}

/**
 * Mapea las claves t├®cnicas de GRANT_TYPES a etiquetas legibles para la interfaz.
 * @param {string} grantType
 * @returns {string}
 */
export function formatGrantTypeLabel(grantType) {
  const labels = {
    [GRANT_TYPES.KIT_CONSULTING]: 'Kit Consulting (Asesoramiento IA)',
    [GRANT_TYPES.KIT_DIGITAL]: 'Kit Digital',
    [GRANT_TYPES.CDTI_NEOTEC]: 'CDTI Neotec',
    [GRANT_TYPES.INCIBE_CIBER]: 'INCIBE Ciberseguridad',
    [GRANT_TYPES.IMPULSO_IA]: 'Programa Impulso IA',
    [GRANT_TYPES.GENERAL_SUBSIDY]: 'Subvenci├│n General / Ordenanza GRC'
  };
  return labels[grantType] || grantType || 'No Especificado';
}
