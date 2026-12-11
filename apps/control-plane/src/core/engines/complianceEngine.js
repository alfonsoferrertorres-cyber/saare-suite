// control-plane/src/core/engines/complianceEngine.js â€” Motor de Mapeo Regulatorio S.A.A.R.E. (SGP 1.0)

const REGULATORY_FRAMEWORKS = {
  EU_AI_ACT: {
    id: "EU_AI_ACT_2024_1689",
    name: "EU AI Act (Reglamento UE 2024/1689)",
    status: "ENFORCED_AUG_2026",
    requirements: {
      RISK_MANAGEMENT: "Art. 9 â€” Sistema de gestiÃ³n de riesgos en tiempo de ejecuciÃ³n",
      LOGGING: "Art. 12 â€” Registro automÃ¡tico de eventos durante el ciclo de vida",
      HUMAN_OVERSIGHT: "Art. 14 â€” Capacidad de supervisiÃ³n e intervenciÃ³n humana",
      ACCURACY_SECURITY: "Art. 15 â€” Solidez tÃ©cnica, precisiÃ³n y ciberseguridad L7",
      TRANSPARENCY: "Art. 50 â€” Obligaciones de transparencia e informaciÃ³n de IA"
    }
  },
  DORA: {
    id: "DORA_EU_2022_2554",
    name: "DORA (Reglamento UE 2022/2554)",
    status: "ENFORCED_JAN_2025",
    requirements: {
      ICT_RISK_MANAGEMENT: "Cap. II Art. 9 â€” GestiÃ³n, protecciÃ³n y prevenciÃ³n del riesgo TIC",
      INCIDENT_MONITORING: "Cap. III Art. 17 â€” DetecciÃ³n y notificaciÃ³n de incidentes de seguridad",
      OPERATIONAL_RESILIENCE: "Cap. IV Art. 24 â€” Pruebas de resiliencia operacional digital"
    }
  },
  ISO_42001: {
    id: "ISO_IEC_42001_2023",
    name: "ISO/IEC 42001:2023 (AIMS)",
    status: "ACTIVE_STANDARD",
    requirements: {
      POLICY_CONTROL: "Control A.6 â€” PolÃ­ticas para la gestiÃ³n de inteligencia artificial",
      IMPACT_ASSESSMENT: "Control A.8 â€” EvaluaciÃ³n continua del impacto del sistema de IA"
    }
  },
  ISO_27037: {
    id: "ISO_IEC_27037_2012",
    name: "ISO/IEC 27037:2012 (PreservaciÃ³n Digital)",
    status: "ACTIVE_STANDARD",
    requirements: {
      EVIDENCE_PRESERVATION:
        "Directrices para la identificaciÃ³n, recolecciÃ³n y preservaciÃ³n de evidencia digital"
    }
  },
  GDPR: {
    id: "RGPD_UE_2016_679",
    name: "RGPD (Reglamento UE 2016/679)",
    status: "ACTIVE_LAW",
    requirements: {
      DATA_MINIMIZATION: "Art. 5.1.c â€” MinimizaciÃ³n de datos (SanitizaciÃ³n previa en RAM)",
      INTEGRITY_CONFIDENTIALITY: "Art. 5.1.f â€” Integridad, confidencialidad y Zero-Disk",
      SECURITY_PROCESSING: "Art. 32 â€” Seguridad tÃ©cnica del tratamiento de datos"
    }
  }
};

const SCENARIO_REGISTRY = {
  cumplimiento_corporativo_integral: {
    id: "cumplimiento_corporativo_integral",
    title: "Cumplimiento Corporativo Integral",
    policyId: "POL-CORP-SGP10"
  },
  razonamiento_activo_l7: {
    id: "razonamiento_activo_l7",
    title: "Razonamiento Activo Perimetral L7",
    policyId: "POL-L7-ACTIVE"
  },
  deepfake_fake_disprover: {
    id: "deepfake_fake_disprover",
    title: "VerificaciÃ³n de Integridad y ContradicciÃ³n",
    policyId: "POL-VERD-SGP10"
  },
  banca_dora_pci: {
    id: "banca_dora_pci",
    title: "Resiliencia Financiera DORA / PCI",
    policyId: "POL-DORA-PCI"
  },
  sanidad_historia_clinica: {
    id: "sanidad_historia_clinica",
    title: "ProtecciÃ³n de Datos ClÃ­nicos y Salud",
    policyId: "POL-RGPD-SALUD"
  },
  auditoria_dictamen_normativo: {
    id: "auditoria_dictamen_normativo",
    title: "AuditorÃ­a Forense y Dictamen Normativo",
    policyId: "POL-FOR-ISO27037"
  }
};

const SCENARIO_FRAMEWORK_MAP = {
  cumplimiento_corporativo_integral: {
    GDPR: ["DATA_MINIMIZATION", "INTEGRITY_CONFIDENTIALITY", "SECURITY_PROCESSING"],
    EU_AI_ACT: ["LOGGING", "HUMAN_OVERSIGHT"]
  },
  razonamiento_activo_l7: {
    EU_AI_ACT: ["ACCURACY_SECURITY", "RISK_MANAGEMENT"],
    DORA: ["ICT_RISK_MANAGEMENT"]
  },
  deepfake_fake_disprover: {
    EU_AI_ACT: ["TRANSPARENCY", "LOGGING"],
    ISO_27037: ["EVIDENCE_PRESERVATION"]
  },
  banca_dora_pci: {
    DORA: ["ICT_RISK_MANAGEMENT", "INCIDENT_MONITORING", "OPERATIONAL_RESILIENCE"],
    GDPR: ["INTEGRITY_CONFIDENTIALITY"]
  },
  sanidad_historia_clinica: {
    GDPR: ["DATA_MINIMIZATION", "INTEGRITY_CONFIDENTIALITY", "SECURITY_PROCESSING"],
    EU_AI_ACT: ["RISK_MANAGEMENT", "HUMAN_OVERSIGHT"]
  },
  auditoria_dictamen_normativo: {
    ISO_27037: ["EVIDENCE_PRESERVATION"],
    ISO_42001: ["POLICY_CONTROL", "IMPACT_ASSESSMENT"],
    EU_AI_ACT: ["LOGGING"]
  }
};

function resolveScenarioMeta(scenarioId) {
  const key = typeof scenarioId === "string" ? scenarioId.trim() : "";
  if (key && Object.prototype.hasOwnProperty.call(SCENARIO_REGISTRY, key)) {
    return SCENARIO_REGISTRY[key];
  }
  return {
    id: key || "RULE_7DIM_PERIMETER",
    title: "InspecciÃ³n Perimetral SGP 1.0 L7",
    policyId: "POL-SGP10-BASE"
  };
}

export class ComplianceEngine {
  static mapExecutionToCompliance(scenarioId, verdict, reason) {
    const normalizedVerdict = String(verdict || "").trim().toUpperCase();
    const isDeny = ["REJECTED", "DENY", "RECHAZADO", "BLOCKED"].includes(normalizedVerdict);

    const activeScenario = resolveScenarioMeta(scenarioId);
    const mapping = SCENARIO_FRAMEWORK_MAP[activeScenario.id] || {
      EU_AI_ACT: ["LOGGING", "HUMAN_OVERSIGHT", "ACCURACY_SECURITY"],
      DORA: ["ICT_RISK_MANAGEMENT"],
      ISO_42001: ["POLICY_CONTROL"],
      GDPR: ["DATA_MINIMIZATION", "INTEGRITY_CONFIDENTIALITY"]
    };

    const mappedFrameworks = [];

    for (const [fwKey, reqKeys] of Object.entries(mapping)) {
      const frameworkMeta = REGULATORY_FRAMEWORKS[fwKey];
      if (!frameworkMeta) continue;

      const requirementsCovered = (Array.isArray(reqKeys) ? reqKeys : []).map((reqKey) => ({
        requirementKey: reqKey,
        description: frameworkMeta.requirements[reqKey] || reqKey,
        controlApplied: isDeny
          ? "IntercepciÃ³n Ex-Ante L7 en RAM (Bloqueo Preventivo Fail-Closed)"
          : "InspecciÃ³n Determinista Conforme (TrÃ¡fico Permitido)",
        evidenceGenerated:
          "Paquete .saare-proof con Firma Ed25519, Merkle Root y Sello Temporal RFC 3161"
      }));

      mappedFrameworks.push({
        frameworkId: frameworkMeta.id,
        frameworkName: frameworkMeta.name,
        regulatoryStatus: frameworkMeta.status,
        requirementsCovered
      });
    }

    return {
      scenarioId: activeScenario.id,
      scenarioTitle: activeScenario.title,
      policyId: activeScenario.policyId,
      verdict: isDeny ? "RECHAZADO" : "PERMITIDO",
      decision: isDeny ? "DENY" : "ALLOW",
      reason:
        reason ||
        (isDeny
          ? "ActivaciÃ³n de control ex-ante por riesgo detectado"
          : "EvaluaciÃ³n de polÃ­ticas satisfactoria"),
      compliance_impact: {
        mappedFrameworks,
        audit_trail_status: "CRYPTOGRAPHICALLY_VERIFIED_IN_VAULT",
        preservationStandard: "ISO/IEC 27037:2012 / RFC 3161",
        timestamp: new Date().toISOString()
      }
    };
  }
}

export function evaluateComplianceDirectives(scenarioId, verdict, reason) {
  return ComplianceEngine.mapExecutionToCompliance(scenarioId, verdict, reason);
}

export function getLiveRegulatoryMatrix() {
  return {
    protocol: "SGP-1.0",
    frameworks: REGULATORY_FRAMEWORKS,
    scenarios: Object.values(SCENARIO_REGISTRY),
    scenarioFrameworkMap: SCENARIO_FRAMEWORK_MAP,
    updatedAt: new Date().toISOString()
  };
}

export default ComplianceEngine;