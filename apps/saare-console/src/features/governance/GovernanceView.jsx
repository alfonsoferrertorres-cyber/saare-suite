// saare-console/src/features/governance/GovernanceView.jsx
import React, { useMemo, useState } from 'react';
import {
  GRC_MASTER_MATRIX,
  evaluateControlReadiness
} from '../../config/grcMasterMatrix';

const ENFORCEMENT_BADGE = {
  EX_ANTE_POLICY: { label: 'EX-ANTE POLICY', bg: '#DBEAFE', color: '#1D4ED8', border: '#93C5FD' },
  DENY_EX_ANTE: { label: 'DENY EX-ANTE', bg: '#FEE2E2', color: '#B91C1C', border: '#FCA5A5' },
  FAIL_CLOSED: { label: 'FAIL-CLOSED', bg: '#FEF3C7', color: '#B45309', border: '#FCD34D' },
  AUDIT_LOG: { label: 'AUDIT LOG', bg: '#CCFBF1', color: '#0F766E', border: '#99F6E4' },
  CRYPTO_SEAL: { label: 'CRYPTO SEAL', bg: '#DCFCE7', color: '#15803D', border: '#86EFAC' }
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

  return (
    <section
      aria-label="Matriz Maestra GRC y Justificación de Subvenciones"
      style={{
        background: '#FFFFFF',
        border: '1px solid #E2E8F0',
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
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700', color: '#0F172A' }}>
              {GRC_MASTER_MATRIX.standard} · v{GRC_MASTER_MATRIX.governanceVersion}
            </h3>
            <span
              className="saare-mono"
              style={{
                fontSize: '0.68rem',
                fontWeight: '700',
                padding: '2px 8px',
                borderRadius: '999px',
                background: hasMerkleSeal ? '#DCFCE7' : '#FEF3C7',
                color: hasMerkleSeal ? '#15803D' : '#B45309',
                border: `1px solid ${hasMerkleSeal ? '#86EFAC' : '#FCD34D'}`
              }}
            >
              {hasMerkleSeal
                ? `LOTE MERKLE SELLADO: ${merkleBatch.batchId}`
                : 'LOTE MERKLE REQUERIDO PARA DOSSIER'}
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: '#475569' }}>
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
                background: '#FFFFFF',
                color: '#0F172A',
                border: '1px solid #CBD5E1',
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
            disabled={requiresMerkle && !hasMerkleSeal}
            title={
              requiresMerkle && !hasMerkleSeal
                ? 'Se requiere un lote Merkle sellado antes de exportar el dossier'
                : 'Exportar dossier técnico con matriz GRC y lote Merkle'
            }
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              background: requiresMerkle && !hasMerkleSeal ? '#E2E8F0' : '#334155',
              color: requiresMerkle && !hasMerkleSeal ? '#64748B' : '#FFFFFF',
              border: '1px solid transparent',
              fontSize: '0.74rem',
              fontWeight: '600',
              cursor: requiresMerkle && !hasMerkleSeal ? 'not-allowed' : 'pointer'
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
            background: hasMerkleSeal ? '#DCFCE7' : '#FEF3C7',
            border: `1px solid ${hasMerkleSeal ? '#86EFAC' : '#FCD34D'}`,
            color: hasMerkleSeal ? '#15803D' : '#B45309',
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
            border: '1px solid #CBD5E1',
            background: selectedFramework === 'ALL' ? '#0F172A' : '#F8FAFC',
            color: selectedFramework === 'ALL' ? '#FFFFFF' : '#334155',
            cursor: 'pointer'
          }}
        >
          Todos los marcos ({GRC_MASTER_MATRIX.controls.length})
        </button>

        {GRC_MASTER_MATRIX.legalGovernance.frameworks.map((fw) => (
          <button
            key={fw}
            type="button"
            onClick={() => setSelectedFramework(fw)}
            style={{
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.7rem',
              fontWeight: '600',
              border: '1px solid #CBD5E1',
              background: selectedFramework === fw ? '#0F172A' : '#F8FAFC',
              color: selectedFramework === fw ? '#FFFFFF' : '#334155',
              cursor: 'pointer'
            }}
          >
            {fw}
          </button>
        ))}
      </div>

      {/* Lista de controles SAARE-GRC-01..05 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {filteredControls.map((ctrl) => {
          const badge = ENFORCEMENT_BADGE[ctrl.enforcementMode] || {
            label: ctrl.enforcementMode,
            bg: '#F1F5F9',
            color: '#334155',
            border: '#CBD5E1'
          };
          const isVerified = ctrl.status === 'VERIFICADO';

          return (
            <article
              key={ctrl.controlId}
              style={{
                border: '1px solid #E2E8F0',
                borderRadius: '10px',
                padding: '14px',
                background: '#F8FAFC',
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
                  <strong className="saare-mono" style={{ fontSize: '0.8rem', color: '#0F172A' }}>
                    {ctrl.controlId}
                  </strong>
                  <span style={{ fontSize: '0.82rem', fontWeight: '700', color: '#0F172A' }}>
                    {ctrl.domain}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span
                    className="saare-mono"
                    style={{
                      fontSize: '0.66rem',
                      fontWeight: '700',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: badge.bg,
                      color: badge.color,
                      border: `1px solid ${badge.border}`
                    }}
                  >
                    {badge.label}
                  </span>
                  <span
                    className="saare-mono"
                    style={{
                      fontSize: '0.66rem',
                      fontWeight: '700',
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: isVerified ? '#DCFCE7' : '#FEF3C7',
                      color: isVerified ? '#15803D' : '#B45309',
                      border: `1px solid ${isVerified ? '#86EFAC' : '#FCD34D'}`
                    }}
                  >
                    {ctrl.status}
                  </span>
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
                        background: '#FFFFFF',
                        border: '1px solid #CBD5E1',
                        color: '#334155'
                      }}
                    >
                      {frameworkKey}: {refs.join(', ')}
                    </span>
                  ))}
              </div>

              {/* Evidencias requeridas */}
              <div style={{ fontSize: '0.73rem', color: '#334155' }}>
                <strong>Evidencias exigibles:</strong>{' '}
                {ctrl.requiredEvidence.join(' · ')}
              </div>

              {/* Nota de justificación para subvenciones */}
              <div
                style={{
                  fontSize: '0.73rem',
                  color: '#0F172A',
                  background: '#FFFFFF',
                  borderLeft: '3px solid #0F766E',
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