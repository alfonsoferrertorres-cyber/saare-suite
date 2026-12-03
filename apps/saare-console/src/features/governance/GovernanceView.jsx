// saare-console/src/features/governance/GovernanceView.jsx
import React, { useMemo, useState } from 'react';
import {
  GRC_MASTER_MATRIX,
  evaluateControlReadiness
} from '../../config/grcMasterMatrix';
import StatusPill from '../../components/StatusPill';
import { UI_THEME } from '../../config/uiTheme';

const ENFORCEMENT_BADGE = {
  EX_ANTE_POLICY: { label: 'EX-ANTE POLICY', tone: 'blue' },
  DENY_EX_ANTE: { label: 'DENY EX-ANTE', tone: 'red' },
  FAIL_CLOSED: { label: 'FAIL-CLOSED', tone: 'amber' },
  AUDIT_LOG: { label: 'AUDIT LOG', tone: 'teal' },
  CRYPTO_SEAL: { label: 'CRYPTO SEAL', tone: 'green' }
};

export function GrcMasterMatrixSection({
  tenantId = '',
  merkleBatch = null, // { batchId, merkleRoot, timestampTsa }
  complianceFlags = {}, // { hasActivePolicies, hasActiveDlp, isFailClosed, hasAuditHistory }
  onSealMerkleBatch,
  onExportGrantDossier
}) {
  const [selectedFramework, setSelectedFramework] = useState('ALL');
  const [exportFeedback, setExportFeedback] = useState('');

  const hasMerkleSeal = Boolean(merkleBatch?.batchId && merkleBatch?.merkleRoot);
  const requiresMerkle = GRC_MASTER_MATRIX.consultantWorkflow.merkleBatchRequiredForGrantExport;

  const evaluatedControls = useMemo(() => {
    return GRC_MASTER_MATRIX.controls.map((control) => {
      const status = evaluateControlReadiness(control, {
        ...complianceFlags,
        hasMerkleSeal
      });
      return { ...control, status };
    });
  }, [complianceFlags, hasMerkleSeal]);

  const filteredControls = useMemo(() => {
    if (selectedFramework === 'ALL') return evaluatedControls;
    const keyMap = {
      'ISO/IEC 42001': 'iso42001',
      'EU AI Act': 'aiAct',
      'RGPD / LOPDGDD': 'rgpd',
      'CCN-STIC 863': 'ccnStic863',
      'ISO/IEC 27037': 'iso27037',
      DORA: 'dora'
    };
    const mappingKey = keyMap[selectedFramework];
    if (!mappingKey) return evaluatedControls;
    return evaluatedControls.filter(
      (ctrl) => Array.isArray(ctrl.mappings?.[mappingKey]) && ctrl.mappings[mappingKey].length > 0
    );
  }, [evaluatedControls, selectedFramework]);

  const handleGrantDossierExport = () => {
    if (requiresMerkle && !hasMerkleSeal) {
      setExportFeedback(
        'Bloqueado por política GRC: debes sellar un lote Merkle (SAARE-GRC-05) antes de exportar el dossier de subvención.'
      );
      return;
    }

    const payload = {
      standard: GRC_MASTER_MATRIX.standard,
      governanceVersion: GRC_MASTER_MATRIX.governanceVersion,
      tenantId: tenantId || 'SIN_TENANT',
      exportedAt: new Date().toISOString(),
      merkleBatch: {
        batchId: merkleBatch?.batchId || null,
        merkleRoot: merkleBatch?.merkleRoot || null,
        timestampTsa: merkleBatch?.timestampTsa || null
      },
      frameworks: GRC_MASTER_MATRIX.legalGovernance.frameworks,
      controls: evaluatedControls.map((c) => ({
        controlId: c.controlId,
        domain: c.domain,
        enforcementMode: c.enforcementMode,
        status: c.status,
        mappings: c.mappings,
        requiredEvidence: c.requiredEvidence,
        grantJustificationNote: c.grantJustificationNote
      }))
    };

    if (typeof onExportGrantDossier === 'function') {
      onExportGrantDossier(payload);
    } else if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dossier_grc_subvencion_${tenantId || 'TENANT'}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    setExportFeedback(
      `Dossier GRC exportado con sello Merkle [${merkleBatch?.batchId || 'OK'}].`
    );
  };

  const isExportBlocked = requiresMerkle && !hasMerkleSeal;

  return (
    <section
      aria-label="Matriz Maestra GRC y Justificación de Subvenciones"
      style={{
        background: UI_THEME.cardBg,
        border: `1px solid ${UI_THEME.border}`,
        borderRadius: '12px',
        padding: '18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px'
      }}
    >
      {/* Cabecera y acción de exportación protegida por Merkle */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '12px',
          flexWrap: 'wrap'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              {GRC_MASTER_MATRIX.standard} · v{GRC_MASTER_MATRIX.governanceVersion}
            </h3>
            <StatusPill
              tone={hasMerkleSeal ? 'green' : 'amber'}
              mono
              size="xs"
              style={{ fontWeight: '700' }}
            >
              {hasMerkleSeal
                ? `LOTE MERKLE SELLADO: ${merkleBatch.batchId}`
                : 'LOTE MERKLE REQUERIDO PARA DOSSIER'}
            </StatusPill>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: UI_THEME.textSecondary }}>
            Trazabilidad normativa multi-marco, evidencias exigibles y notas justificativas para auditoría y ayudas.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {!hasMerkleSeal && typeof onSealMerkleBatch === 'function' && (
            <button
              type="button"
              onClick={onSealMerkleBatch}
              style={{
                padding: '7px 12px',
                borderRadius: '8px',
                background: UI_THEME.secondaryBtnBg,
                color: UI_THEME.textPrimary,
                border: `1px solid ${UI_THEME.borderStrong}`,
                fontSize: '0.74rem',
                fontWeight: '600',
                cursor: 'pointer'
              }}
            >
              Sellar lote Merkle ahora
            </button>
          )}

          <button
            type="button"
            onClick={handleGrantDossierExport}
            disabled={isExportBlocked}
            title={
              isExportBlocked
                ? 'Se requiere un lote Merkle sellado antes de exportar el dossier'
                : 'Exportar dossier técnico con matriz GRC y lote Merkle'
            }
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              background: isExportBlocked ? UI_THEME.mutedBarBg : UI_THEME.primaryBtnBg,
              color: isExportBlocked ? UI_THEME.textMuted : UI_THEME.primaryBtnText,
              border: '1px solid transparent',
              fontSize: '0.74rem',
              fontWeight: '600',
              cursor: isExportBlocked ? 'not-allowed' : 'pointer'
            }}
          >
            Exportar dossier de subvención
          </button>
        </div>
      </div>

      {exportFeedback && (
        <div
          role="status"
          style={{
            padding: '8px 12px',
            borderRadius: '8px',
            background: hasMerkleSeal ? UI_THEME.greenBg : UI_THEME.amberBg,
            border: `1px solid ${hasMerkleSeal ? UI_THEME.greenBorder : UI_THEME.amberBorder}`,
            color: hasMerkleSeal ? UI_THEME.green : UI_THEME.amber,
            fontSize: '0.74rem',
            fontWeight: '600'
          }}
        >
          {exportFeedback}
        </div>
      )}

      {/* Filtro por marco normativo */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={() => setSelectedFramework('ALL')}
          style={{
            padding: '4px 10px',
            borderRadius: '999px',
            fontSize: '0.7rem',
            fontWeight: '600',
            border: `1px solid ${UI_THEME.borderStrong}`,
            background: selectedFramework === 'ALL' ? UI_THEME.textPrimary : UI_THEME.softBg,
            color: selectedFramework === 'ALL' ? UI_THEME.primaryBtnText : UI_THEME.secondaryBtnText,
            cursor: 'pointer'
          }}
        >
          Todos los marcos ({GRC_MASTER_MATRIX.controls.length})
        </button>

        {GRC_MASTER_MATRIX.legalGovernance.frameworks.map((fw) => {
          const active = selectedFramework === fw;
          return (
            <button
              key={fw}
              type="button"
              onClick={() => setSelectedFramework(fw)}
              style={{
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '0.7rem',
                fontWeight: '600',
                border: `1px solid ${UI_THEME.borderStrong}`,
                background: active ? UI_THEME.textPrimary : UI_THEME.softBg,
                color: active ? UI_THEME.primaryBtnText : UI_THEME.secondaryBtnText,
                cursor: 'pointer'
              }}
            >
              {fw}
            </button>
          );
        })}
      </div>

      {/* Lista de controles SAARE-GRC-01..05 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {filteredControls.map((ctrl) => {
          const badge = ENFORCEMENT_BADGE[ctrl.enforcementMode] || {
            label: ctrl.enforcementMode,
            tone: 'neutral'
          };
          const isVerified = ctrl.status === 'VERIFICADO';

          return (
            <article
              key={ctrl.controlId}
              style={{
                border: `1px solid ${UI_THEME.border}`,
                borderRadius: '10px',
                padding: '14px',
                background: UI_THEME.softBg,
                display: 'flex',
                flexDirection: 'column',
                gap: '8px'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <strong className="saare-mono" style={{ fontSize: '0.8rem', color: UI_THEME.textPrimary }}>
                    {ctrl.controlId}
                  </strong>
                  <span style={{ fontSize: '0.82rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
                    {ctrl.domain}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <StatusPill tone={badge.tone} mono size="xs" style={{ fontWeight: '700' }}>
                    {badge.label}
                  </StatusPill>
                  <StatusPill
                    tone={isVerified ? 'green' : 'amber'}
                    mono
                    size="xs"
                    style={{ fontWeight: '700' }}
                  >
                    {ctrl.status}
                  </StatusPill>
                </div>
              </div>

              {/* Mapeo normativo */}
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '0.69rem' }}>
                {Object.entries(ctrl.mappings || {})
                  .filter(([, refs]) => Array.isArray(refs) && refs.length > 0)
                  .map(([frameworkKey, refs]) => (
                    <span
                      key={frameworkKey}
                      className="saare-mono"
                      style={{
                        padding: '2px 7px',
                        borderRadius: '6px',
                        background: UI_THEME.cardBg,
                        border: `1px solid ${UI_THEME.borderStrong}`,
                        color: UI_THEME.secondaryBtnText
                      }}
                    >
                      {frameworkKey}: {refs.join(', ')}
                    </span>
                  ))}
              </div>

              {/* Evidencias requeridas */}
              <div style={{ fontSize: '0.73rem', color: UI_THEME.secondaryBtnText }}>
                <strong>Evidencias exigibles:</strong>{' '}
                {ctrl.requiredEvidence.join(' · ')}
              </div>

              {/* Nota de justificación para subvenciones */}
              <div
                style={{
                  fontSize: '0.73rem',
                  color: UI_THEME.textPrimary,
                  background: UI_THEME.cardBg,
                  borderLeft: `3px solid ${UI_THEME.teal}`,
                  padding: '8px 10px',
                  borderRadius: '6px'
                }}
              >
                <strong>Nota de justificación:</strong> {ctrl.grantJustificationNote}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export default GrcMasterMatrixSection;