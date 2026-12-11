// saare-console/src/utils/claimsTaxonomy.js

export const CLAIMS_TAXONOMY = Object.freeze({
  EU_AI_ACT_ART15: Object.freeze({
    code: 'EU AI Act Art. 15',
    title: 'Precisi├│n, Robustez y Ciberseguridad Ex-Ante',
    category: 'Gobernanza Regulatoria EU',
    description:
      'Exige resiliencia contra vulnerabilidades de IA, inyecci├│n de prompts y manipulaci├│n de datos.',
    controlVector: 'L7 Interception Shield + FAIL-CLOSED RAM Isolation'
  }),
  EU_AI_ACT_ART27: Object.freeze({
    code: 'EU AI Act Art. 27',
    title: 'Evaluaci├│n de Impacto en Derechos Fundamentales (FRIA)',
    category: 'Evaluaci├│n de Riesgos',
    description:
      'Obligaci├│n para desplegadores de sistemas de alto riesgo de evaluar impactos en derechos fundamentales.',
    controlVector: 'FRIA Wizard + Merkle Proof Anchoring'
  }),
  OWASP_LLM_01: Object.freeze({
    code: 'LLM01:2025',
    title: 'Prompt Injection (Directa e Indirecta)',
    category: 'OWASP LLM Top 10',
    description:
      'Manipulaci├│n de entrada para eludir barreras de seguridad o ejecutar acciones no autorizadas.',
    controlVector: 'Semantic Prompt Filtering + Strict Regex Boundaries'
  }),
  OWASP_LLM_02: Object.freeze({
    code: 'LLM02:2025',
    title: 'Divulgaci├│n de Datos Sensibles (PII Leakage)',
    category: 'OWASP LLM Top 10',
    description:
      'Fuga inadvertida de PII, secretos comerciales o credenciales en respuestas de LLMs.',
    controlVector: 'RAM PII Sanitization Engine + Masking'
  }),
  DORA_ICT_RISK: Object.freeze({
    code: 'DORA Art. 6',
    title: 'Gesti├│n del Riesgo de las TIC e Invariantes Operativos',
    category: 'Resiliencia Financiera',
    description:
      'Marcos de prueba de resiliencia operativa digital y mitigaci├│n de proveedores de software.',
    controlVector: 'Circuit Breaker + Resilience Lab Invariants'
  }),
  ISO_42001_A8: Object.freeze({
    code: 'ISO/IEC 42001 A.8',
    title: 'Controles Operativos y Cadena de Custodia',
    category: 'Est├índar Internacional IA',
    description:
      'Trazabilidad inmutable de decisiones tomadas por agentes de Inteligencia Artificial.',
    controlVector: 'Ed25519 Signatures + RFC 3161 Qualified TSA'
  })
});

export default CLAIMS_TAXONOMY;
