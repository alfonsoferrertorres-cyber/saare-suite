// saare-console/src/services/governanceTemplatesEngine.js â€” Generador de plantillas GRC acotado por tenant
import { SAARE_CONFIG } from '../config/saareState';
import { sanitizeTenantCode, isValidTenantCode } from './api/apiService';

export function generateVirginizedGovernancePackage({
  tenantId = '',
  userEmail = '',
  userRole = '',
  evidences = [],
  customFilters = [],
  metrics = {}
} = {}) {
  const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
  const timestamp = new Date().toISOString();
  const safeMetrics = metrics && typeof metrics === 'object' ? metrics : {};

  const scopedEvidences = Array.isArray(evidences)
    ? evidences.filter((e) => {
        if (!e || typeof e !== 'object') return false;
        if (!cleanTenant) return false;
        const rawEvTenant =
          e.tenantId || e.tenant || e.tenant_id || e.raw?.tenant_id || e.raw?.tenant || '';
        return sanitizeTenantCode(rawEvTenant) === cleanTenant;
      })
    : [];

  const safeCustomFilters = Array.isArray(customFilters) ? customFilters : [];

  const deniedEvidences = scopedEvidences.filter(
    (e) =>
      e.decision === 'DENY' ||
      e.verdict === 'RECHAZADO' ||
      e.verdict === 'REJECTED' ||
      e.final_decision === 'DENY'
  );

  const sampleMerkle =
    scopedEvidences[0]?.merkleRoot ||
    scopedEvidences[0]?.merkle_root ||
    scopedEvidences[0]?.proofBundle?.payloadHash ||
    '';

  const trustAnchor = SAARE_CONFIG?.TRUST_ANCHOR || '';
  const safeCreativeId = SAARE_CONFIG?.SAFE_CREATIVE_ID || '';
  const activeRulesCount = safeCustomFilters.length;

  return {
    metadata: {
      generator: 'S.A.A.R.E. Governance Engine',
      trustAnchor,
      safeCreativeId,
      tenantId: cleanTenant,
      operatorEmail: String(userEmail || '').trim(),
      operatorRole: String(userRole || '').trim(),
      generatedAt: timestamp
    },
    itRiskAssessment: {
      title: 'INFORME DE GESTIÃ“N DE RIESGOS TECNOLÃ“GICOS Y RESILIENCIA OPERATIVA',
      framework: 'EU Regulation 2022/2554 (DORA) / ISO/IEC 27001:2022',
      executiveSummary: {
        totalAuditedPrompts: scopedEvidences.length,
        threatsInterceptedExAnte: deniedEvidences.length,
        residualRiskLevel: safeMetrics.residualRiskLevel ?? null
      },
      riskHeatmap: Array.isArray(safeMetrics.riskHeatmap) ? safeMetrics.riskHeatmap : []
    },
    dpiaAssessment: {
      title: 'EVALUACIÃ“N DE IMPACTO EN LA PROTECCIÃ“N DE DATOS (EIPD / DPIA)',
      framework: 'RGPD (Reglamento UE 2016/679) / LOPDGDD 3/2018',
      dataCycle: {
        origin: 'Entradas de texto e inferencias procesadas por usuarios autorizados',
        storage: safeMetrics.storageMode || 'OperaciÃ³n VolÃ¡til en RAM',
        transfers: safeMetrics.transfersPolicy || 'SegÃºn configuraciÃ³n del tenant',
        destruction: safeMetrics.retentionPolicy || 'SegÃºn polÃ­tica de retenciÃ³n del tenant'
      },
      proportionalityAnalysis:
        safeMetrics.proportionalityAnalysis ||
        'EvaluaciÃ³n sujeta a los parÃ¡metros y polÃ­ticas configuradas por el tenant.',
      identifiedMitigations: {
        piiRedaction: safeMetrics.piiRedaction || 'SanitizaciÃ³n configurada por polÃ­tica del tenant',
        evidenceAnchoring: sampleMerkle || null,
        arcoRights: safeMetrics.arcoRights || 'Gestionado segÃºn procedimientos del tenant'
      },
      dpoApproval: {
        status: 'PENDIENTE_REVISION',
        dpoRole: String(userRole || '').trim(),
        signatureTimestamp: timestamp
      }
    },
    aiBiasReport: {
      title: 'INFORME DE EVALUACIÃ“N Y MITIGACIÃ“N DE SESGOS',
      framework: 'EU Artificial Intelligence Act (Regulation UE 2024/1689)',
      modelInventory: {
        nodeType: 'PEP L7 Gateway',
        activePolicyRules: activeRulesCount,
        inspectedTraceCount: scopedEvidences.length
      },
      representativenessMetrics: {
        disparateImpactRatio: safeMetrics.disparateImpactRatio ?? null,
        stochasticDesviationDeltaE: safeMetrics.stochasticDesviationDeltaE ?? null,
        biasAuditResult: safeMetrics.biasAuditResult ?? null
      },
      appliedMitigations:
        safeMetrics.appliedMitigations || 'SegÃºn reglas activas del tenant.',
      humanInTheLoopClause:
        safeMetrics.humanInTheLoopClause ||
        'Sujeto a los protocolos de supervisiÃ³n definidos por el tenant.'
    },
    einfEsgReport: {
      title: 'ESTADO DE INFORMACIÃ“N NO FINANCIERA (EINF) Y DECLARACIÃ“N DNSH',
      framework: 'Directiva CSRD (UE 2022/2464) / Marco DNSH',
      governanceDimension: {
        rbacSeatsStatus: safeMetrics.rbacSeatsStatus || 'Configurado por tenant',
        ethicalChannelIncidents: safeMetrics.ethicalChannelIncidents ?? null,
        auditTrailIntegrity: sampleMerkle ? 'REGISTRADO' : 'SIN_EVIDENCIA'
      },
      environmentalDimension: {
        dnshComplianceStatus: safeMetrics.dnshComplianceStatus ?? null,
        gpuEnergySavingsPercentage: safeMetrics.gpuEnergySavingsPercentage ?? null,
        ramComputeBytesWritten: safeMetrics.ramComputeBytesWritten ?? null,
        environmentalImpact: safeMetrics.environmentalImpact ?? null
      },
      socialDimension: {
        operatorAccessControl: safeMetrics.operatorAccessControl || 'Configurado por tenant',
        trainingHoursPerOperator: safeMetrics.trainingHoursPerOperator ?? null
      }
    }
  };
}

export default generateVirginizedGovernancePackage;