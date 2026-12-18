// Pure adapter: maps generateVirginizedGovernancePackage output to report template props

const asNonEmptyString = (value) => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : '';
};

const toNumberOr = (value, fallback = 0) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
};

export function mapGovernancePackageToReportProps(governancePackage = {}, overrides = {}) {
  const pkg = governancePackage && typeof governancePackage === 'object' ? governancePackage : {};
  const meta = pkg.metadata && typeof pkg.metadata === 'object' ? pkg.metadata : {};
  const itRisk = pkg.itRiskAssessment && typeof pkg.itRiskAssessment === 'object' ? pkg.itRiskAssessment : {};
  const dpia = pkg.dpiaAssessment && typeof pkg.dpiaAssessment === 'object' ? pkg.dpiaAssessment : {};
  const bias = pkg.aiBiasReport && typeof pkg.aiBiasReport === 'object' ? pkg.aiBiasReport : {};
  const einf = pkg.einfEsgReport && typeof pkg.einfEsgReport === 'object' ? pkg.einfEsgReport : {};

  const safeOverrides = overrides && typeof overrides === 'object' ? overrides : {};
  const vaultOverride = safeOverrides.vault && typeof safeOverrides.vault === 'object' ? safeOverrides.vault : {};
  const grcOverride = safeOverrides.grc && typeof safeOverrides.grc === 'object' ? safeOverrides.grc : {};
  const friaOverride = safeOverrides.fria && typeof safeOverrides.fria === 'object' ? safeOverrides.fria : {};

  const tenantId = asNonEmptyString(meta.tenantId);
  const operatorEmail = asNonEmptyString(meta.operatorEmail);
  const operatorRole = asNonEmptyString(meta.operatorRole);
  const generatedAt = asNonEmptyString(meta.generatedAt);
  const trustAnchor = asNonEmptyString(meta.trustAnchor);
  const safeCreativeId = asNonEmptyString(meta.safeCreativeId);

  const execSummary =
    itRisk.executiveSummary && typeof itRisk.executiveSummary === 'object'
      ? itRisk.executiveSummary
      : {};
  const modelInventory =
    bias.modelInventory && typeof bias.modelInventory === 'object' ? bias.modelInventory : {};
  const biasMetrics =
    bias.representativenessMetrics && typeof bias.representativenessMetrics === 'object'
      ? bias.representativenessMetrics
      : {};
  const mitigations =
    dpia.identifiedMitigations && typeof dpia.identifiedMitigations === 'object'
      ? dpia.identifiedMitigations
      : {};
  const dataCycle = dpia.dataCycle && typeof dpia.dataCycle === 'object' ? dpia.dataCycle : {};
  const dpoApproval =
    dpia.dpoApproval && typeof dpia.dpoApproval === 'object' ? dpia.dpoApproval : {};
  const govDim =
    einf.governanceDimension && typeof einf.governanceDimension === 'object'
      ? einf.governanceDimension
      : {};
  const socialDim =
    einf.socialDimension && typeof einf.socialDimension === 'object' ? einf.socialDimension : {};

  const totalRecords = toNumberOr(
    execSummary.totalAuditedPrompts ?? modelInventory.inspectedTraceCount,
    0
  );
  const threatsIntercepted = toNumberOr(execSummary.threatsInterceptedExAnte, 0);
  const merkleRoot = asNonEmptyString(mitigations.evidenceAnchoring);
  const auditTrailStatus = asNonEmptyString(govDim.auditTrailIntegrity);

  const statementParts = [];
  if (trustAnchor) statementParts.push(`Trust Anchor: ${trustAnchor}`);
  if (safeCreativeId) statementParts.push(`Safe Creative ID: ${safeCreativeId}`);
  const derivedStatement = statementParts.length > 0 ? statementParts.join(' · ') : undefined;

  const vault = {
    audit_id: asNonEmptyString(vaultOverride.audit_id) || undefined,
    tenant_id: tenantId || undefined,
    tenantId: tenantId || undefined,
    operator_email: operatorEmail || undefined,
    audit_node: asNonEmptyString(modelInventory.nodeType) || undefined,
    timestamp: generatedAt || undefined,
    audit_status:
      auditTrailStatus || (totalRecords > 0 ? 'AUDITADO' : 'PENDIENTE'),
    signature_algorithm: asNonEmptyString(vaultOverride.signature_algorithm) || 'Ed25519 / SHA-256',
    total_records: totalRecords,
    merkle_root: merkleRoot || undefined,
    iso_compliance: asNonEmptyString(vaultOverride.iso_compliance) || undefined,
    dora_compliance: asNonEmptyString(itRisk.framework) || undefined,
    aiact_compliance: asNonEmptyString(bias.framework) || undefined,
    statement: derivedStatement,
    ...vaultOverride
  };

  const derivedGaps = [];
  const dpoStatus = asNonEmptyString(dpoApproval.status);
  if (dpoStatus && dpoStatus !== 'APROBADO' && dpoStatus !== 'APPROVED') {
    derivedGaps.push({
      id: 'gap-dpo-approval',
      description: `Revisión DPIA / EIPD en estado ${dpoStatus}`,
      action:
        asNonEmptyString(mitigations.arcoRights) ||
        'Completar validación de privacidad, retención y derechos ARCO del tenant'
    });
  }
  const hitlClause = asNonEmptyString(bias.humanInTheLoopClause);
  if (hitlClause) {
    derivedGaps.push({
      id: 'gap-human-oversight',
      description: `Supervisión humana activa (${asNonEmptyString(modelInventory.nodeType) || 'PEP L7 Gateway'})`,
      action: hitlClause
    });
  }

  const grc = {
    company_name: tenantId || undefined,
    evaluation_date: generatedAt || undefined,
    overall_score: toNumberOr(grcOverride.overall_score, 0),
    ai_act_score: toNumberOr(grcOverride.ai_act_score, 0),
    ai_act_status:
      asNonEmptyString(biasMetrics.biasAuditResult) ||
      (threatsIntercepted > 0 ? 'Con Controles Activos' : 'En Revisión'),
    rd723_score: toNumberOr(grcOverride.rd723_score, 0),
    rd723_status: asNonEmptyString(grcOverride.rd723_status) || 'En Revisión',
    dora_score: toNumberOr(grcOverride.dora_score, 0),
    dora_status: dpoStatus || 'Conforme',
    gaps:
      Array.isArray(grcOverride.gaps) && grcOverride.gaps.length > 0
        ? grcOverride.gaps
        : derivedGaps,
    ...grcOverride
  };

  const privacyParts = [
    asNonEmptyString(dpia.proportionalityAnalysis),
    dataCycle.storage ? `Almacenamiento: ${asNonEmptyString(dataCycle.storage)}` : '',
    dataCycle.retention ? `Retención: ${asNonEmptyString(dataCycle.retention)}` : ''
  ].filter(Boolean);

  const mitigationParts = [
    asNonEmptyString(bias.appliedMitigations),
    asNonEmptyString(mitigations.piiRedaction)
  ].filter(Boolean);

  const fria = {
    use_case_name: asNonEmptyString(friaOverride.use_case_name) || undefined,
    department:
      operatorRole ||
      asNonEmptyString(socialDim.operatorAccessControl) ||
      undefined,
    created_at: generatedAt || undefined,
    author: operatorEmail || undefined,
    risk_category: asNonEmptyString(friaOverride.risk_category) || undefined,
    human_oversight_type: asNonEmptyString(modelInventory.nodeType) || undefined,
    oversight_description: hitlClause || undefined,
    impact_privacy: privacyParts.length > 0 ? privacyParts.join(' - ') : undefined,
    impact_bias:
      biasMetrics.biasAuditResult != null && String(biasMetrics.biasAuditResult).trim() !== ''
        ? String(biasMetrics.biasAuditResult)
        : undefined,
    affected_rights: asNonEmptyString(friaOverride.affected_rights) || undefined,
    mitigation_controls:
      mitigationParts.length > 0 ? mitigationParts.join(' · ') : undefined,
    compliance_status: dpoStatus || undefined,
    signature_hash: merkleRoot || 'PENDIENTE',
    ...friaOverride
  };

  return {
    tenantId,
    vault,
    grc,
    fria
  };
}

export default mapGovernancePackageToReportProps;