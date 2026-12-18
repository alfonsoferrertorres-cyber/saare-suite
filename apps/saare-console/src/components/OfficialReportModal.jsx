import React, { useEffect, useMemo, useState } from 'react';
import pdfGeneratorService, { generatePdfFromElement } from '../services/pdfGeneratorService';
import { sanitizeTenantCode, isValidTenantCode } from '../services/api/apiService';
import { generateVirginizedGovernancePackage } from '../services/governanceTemplatesEngine';
import { mapGovernancePackageToReportProps } from '../services/reportTemplateMapper';
import { VaultReportTemplate } from './reports/VaultReportTemplate';

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

const styles = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(2, 6, 23, 0.85)',
    backdropFilter: 'blur(6px)',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10000,
    padding: '16px'
  },
  modal: {
    backgroundColor: '#ffffff',
    color: '#0f172a',
    width: '100%',
    maxWidth: '896px',
    maxHeight: '90vh',
    overflowY: 'auto',
    borderRadius: '12px',
    padding: '32px',
    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
    position: 'relative',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    border: '1px solid #e2e8f0'
  },
  header: {
    borderBottom: '2px solid #0284c7',
    paddingBottom: '20px',
    marginBottom: '24px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap',
    gap: '16px'
  },
  title: {
    margin: 0,
    fontSize: '1.5rem',
    fontWeight: '900',
    color: '#020617',
    letterSpacing: '-0.025em',
    display: 'flex',
    alignItems: 'center',
    gap: '8px'
  },
  titleBadge: {
    color: '#0284c7',
    fontSize: '0.85rem',
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: '0.05em'
  },
  subtitle: {
    margin: '4px 0 0 0',
    fontSize: '0.75rem',
    color: '#64748b',
    fontFamily: 'monospace'
  },
  metaBox: {
    textAlign: 'left',
    fontSize: '0.72rem',
    fontFamily: 'monospace',
    color: '#475569',
    backgroundColor: '#f8fafc',
    padding: '12px',
    borderRadius: '8px',
    border: '1px solid #e2e8f0',
    lineHeight: '1.5'
  },
  bodyGrid: {
    fontSize: '0.8rem',
    lineHeight: '1.6',
    color: '#334155',
    display: 'grid',
    gap: '24px'
  },
  sectionTitle: {
    margin: '0 0 8px 0',
    fontSize: '0.85rem',
    fontWeight: '800',
    color: '#0f172a',
    borderBottom: '1px solid #e2e8f0',
    paddingBottom: '4px',
    textTransform: 'uppercase',
    fontFamily: 'monospace',
    letterSpacing: '0.05em'
  },
  emptyBox: {
    padding: '16px',
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    color: '#64748b',
    fontFamily: 'monospace',
    fontSize: '0.75rem'
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    marginTop: '8px',
    fontFamily: 'monospace',
    fontSize: '0.72rem',
    textAlign: 'left'
  },
  theadRow: {
    backgroundColor: '#f1f5f9',
    borderBottom: '2px solid #cbd5e1',
    color: '#334155'
  },
  th: {
    padding: '10px'
  },
  tr: {
    borderBottom: '1px solid #e2e8f0'
  },
  cryptoBox: {
    backgroundColor: '#f8fafc',
    padding: '16px',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    fontFamily: 'monospace',
    fontSize: '0.7rem',
    wordBreak: 'break-all',
    display: 'grid',
    gap: '6px'
  },
  footer: {
    marginTop: '32px',
    paddingTop: '16px',
    borderTop: '1px solid #e2e8f0',
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '12px'
  },
  secondaryBtn: {
    padding: '8px 16px',
    backgroundColor: '#f1f5f9',
    color: '#334155',
    fontWeight: '800',
    fontSize: '0.75rem',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    cursor: 'pointer'
  },
  primaryBtn: {
    padding: '8px 20px',
    backgroundColor: '#0284c7',
    color: '#ffffff',
    fontWeight: '800',
    fontSize: '0.75rem',
    borderRadius: '8px',
    border: 'none',
    boxShadow: '0 4px 12px rgba(2, 132, 199, 0.3)',
    cursor: 'pointer'
  }
};

const isLoggedOut = () => {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.sessionStorage?.getItem(LOGGED_OUT_FLAG_KEY) === '1' ||
      window.localStorage?.getItem(LOGGED_OUT_FLAG_KEY) === '1'
    );
  } catch {
    return false;
  }
};

const readStorageItem = (key) => {
  if (typeof window === 'undefined' || isLoggedOut()) return '';
  try {
    return (
      window.sessionStorage?.getItem(key) ||
      window.localStorage?.getItem(key) ||
      ''
    ).trim();
  } catch {
    return '';
  }
};

const readSessionUser = () => {
  const raw = readStorageItem('saare_session_user');
  if (!raw) return {};
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
};

const normalizeEvidenceItem = (item) => {
  if (!item || typeof item !== 'object') return null;

  const decision = item.decision ?? null;
  const derivedVerdict =
    item.verdict ??
    (decision === 'DENY'
      ? 'RECHAZADO (DENY)'
      : decision === 'ALLOW'
        ? 'PERMITIDO (ALLOW)'
        : '—');

  return {
    id: item.id ?? item.evidence_id ?? item.trace_id ?? '—',
    timestamp: item.time ?? item.rawTimestamp ?? item.timestamp ?? '—',
    classification: item.cat ?? item.category ?? item.classification ?? item.type ?? '—',
    verdict: derivedVerdict,
    decision
  };
};

export default function OfficialReportModal({
  isOpen = false,
  onClose,
  reportData,
  evidence,
  tenantId: propTenantId,
  userEmail: propUserEmail
}) {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const generatedAt = useMemo(() => {
    const now = new Date();
    return `${now.toLocaleDateString('es-ES')} • ${now.toLocaleTimeString('es-ES')}`;
  }, []);

  const { userEmail, tenantDomain } = useMemo(() => {
    const sessionUser = readSessionUser();
    const resolvedEmail =
      propUserEmail ??
      reportData?.operatorEmail ??
      sessionUser.email ??
      readStorageItem('saare_user_email') ??
      'No especificado';

    const resolvedTenant =
      propTenantId ??
      reportData?.tenantId ??
      reportData?.tenant_id ??
      evidence?.tenant ??
      evidence?.tenant_id ??
      sessionUser.tenantName ??
      sessionUser.tenantId ??
      readStorageItem('saare_tenant_domain') ??
      readStorageItem('saare_tenant') ??
      'NO_DEFINIDO';

    return {
      userEmail: String(resolvedEmail || '').trim() || 'No especificado',
      tenantDomain: String(resolvedTenant || '').trim() || 'NO_DEFINIDO'
    };
  }, [propUserEmail, propTenantId, reportData, evidence]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const cleanTenant = useMemo(() => {
    const raw =
      propTenantId ||
      reportData?.tenantId ||
      reportData?.tenant_id ||
      '';
    return isValidTenantCode(raw) ? sanitizeTenantCode(raw) : '';
  }, [propTenantId, reportData]);

  const merkleRoot = String(
    reportData?.merkleRoot ??
      reportData?.merkle_root ??
      evidence?.merkleRoot ??
      evidence?.merkle_root ??
      ''
  ).trim();
  const signature = String(
    reportData?.signature ??
      reportData?.ed25519Signature ??
      evidence?.ed25519Signature ??
      evidence?.cryptoSeal ??
      ''
  ).trim();

  const mappedVaultProps = useMemo(() => {
    const rawList = Array.isArray(reportData?.evidences)
      ? reportData.evidences
      : reportData?.evidence
        ? [reportData.evidence]
        : [];
    const scoped = cleanTenant
      ? rawList.filter((ev) => {
          if (!ev || typeof ev !== 'object') return false;
          const evTenant =
            ev.tenantId || ev.tenant || ev.tenant_id || ev.raw?.tenant_id || ev.raw?.tenant || '';
          return sanitizeTenantCode(evTenant) === cleanTenant;
        })
      : [];

    const pkg = generateVirginizedGovernancePackage({
      tenantId: cleanTenant,
      userEmail,
      evidences: scoped
    });

    const { vault } = mapGovernancePackageToReportProps(pkg, {
      vault: {
        audit_id: reportData?.auditId || reportData?.audit_id || undefined,
        tenant_id: cleanTenant || undefined,
        tenantId: cleanTenant || undefined,
        operator_email: userEmail || undefined,
        merkle_root: merkleRoot || undefined
      }
    });

    return vault;
  }, [cleanTenant, userEmail, reportData, merkleRoot]);

  const auditEvidences = useMemo(() => {
    if (Array.isArray(reportData?.evidences) && reportData.evidences.length > 0) {
      return reportData.evidences.map(normalizeEvidenceItem).filter(Boolean);
    }
    const single = normalizeEvidenceItem(evidence);
    return single ? [single] : [];
  }, [reportData, evidence]);



  const tsaRecord = String(
    reportData?.tsaRecord ??
      reportData?.tsa_record ??
      evidence?.tsaRecord ??
      evidence?.tsa_record ??
      ''
  ).trim();

  if (!isOpen || isLoggedOut()) {
    return null;
  }

  const handleClose = () => {
    if (typeof onClose === 'function') {
      onClose();
    }
  };

  const handleDownloadPdf = async () => {
    if (isGeneratingPdf) return;
    setIsGeneratingPdf(true);

    const safeTenant = String(tenantDomain || 'TENANT').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `SAARE_INFORME_OFICIAL_${safeTenant}_${Date.now()}`;

    try {
      if (pdfGeneratorService && typeof pdfGeneratorService.generateFromElement === 'function') {
        await pdfGeneratorService.generateFromElement('official-report-document', {
          filename,
          tenantId: tenantDomain
        });
      } else if (typeof generatePdfFromElement === 'function') {
        await generatePdfFromElement('official-report-document', filename);
      } else if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    } catch {
      if (typeof window !== 'undefined' && typeof window.print === 'function') {
        window.print();
      }
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleBackdropClick = (e) => {
    if (e.target === e.currentTarget) {
      handleClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="official-report-modal-title"
      onClick={handleBackdropClick}
      style={styles.backdrop}
    >
      <div id="official-report-document" style={styles.modal}>
        <div style={{ marginBottom: '20px' }}>
          <VaultReportTemplate id="vault-report-certificate-view" data={mappedVaultProps} />
        </div>
        <header style={styles.header}>
          <div>
            <h1 id="official-report-modal-title" style={styles.title}>
              S.A.A.R.E.
              <span style={styles.titleBadge}>Enterprise Governance Report</span>
            </h1>
            <p style={styles.subtitle}>
              Sovereign AI Authorization &amp; Runtime Enforcement • SGP 1.0
            </p>
          </div>

          <div style={styles.metaBox}>
            <div>
              <strong style={{ color: '#1e293b' }}>Organización:</strong> {tenantDomain}
            </div>
            <div>
              <strong style={{ color: '#1e293b' }}>Operador:</strong> {userEmail}
            </div>
            <div>
              <strong style={{ color: '#1e293b' }}>Fecha:</strong> {generatedAt}
            </div>
            <div style={{ color: '#0369a1', fontWeight: '800', marginTop: '4px' }}>
              Marcos de referencia: NIST CSF 2.0 • OWASP LLM • DORA
            </div>
          </div>
        </header>

        <main style={styles.bodyGrid}>
          <section>
            <h2 style={styles.sectionTitle}>
              Resumen Ejecutivo y Alineación Normativa
            </h2>
            <p style={{ margin: 0 }}>
              Resumen de evidencias y controles registrados para el tenant{' '}
              <strong>{tenantDomain}</strong> bajo los marcos <strong>NIST CSF 2.0</strong>,{' '}
              <strong>OWASP LLM</strong> y el Reglamento Europeo de IA (EU AI Act).
            </p>
          </section>

          <section>
            <h2 style={styles.sectionTitle}>
              Auditoría de Veredictos e Intercepciones L7
            </h2>
            {auditEvidences.length === 0 ? (
              <div style={styles.emptyBox}>
                Sin evidencias registradas para incluir en este informe.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={styles.table}>
                  <thead>
                    <tr style={styles.theadRow}>
                      <th style={styles.th}>ID Evidencia</th>
                      <th style={styles.th}>Timestamp</th>
                      <th style={styles.th}>Clasificación</th>
                      <th style={styles.th}>Dictamen L7</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditEvidences.map((ev, index) => {
                      const isDeny =
                        String(ev.verdict).includes('DENY') ||
                        String(ev.verdict).includes('RECHAZADO') ||
                        ev.decision === 'DENY';

                      return (
                        <tr
                          key={`${ev.id}-${ev.timestamp}-${index}`}
                          style={styles.tr}
                        >
                          <td style={{ padding: '10px', fontWeight: '800', color: '#0f172a' }}>
                            {ev.id}
                          </td>
                          <td style={{ padding: '10px', color: '#64748b' }}>
                            {ev.timestamp}
                          </td>
                          <td style={{ padding: '10px', color: '#075985', fontWeight: '700' }}>
                            {ev.classification}
                          </td>
                          <td
                            style={{
                              padding: '10px',
                              fontWeight: '900',
                              color: isDeny ? '#be123c' : '#047857'
                            }}
                          >
                            {ev.verdict}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section>
            <h2 style={styles.sectionTitle}>
              Validación Criptográfica y Cadena de Custodia (ISO/IEC 27037)
            </h2>
            <div style={styles.cryptoBox}>
              <div>
                <strong style={{ color: '#0f172a' }}>Merkle Root Hash:</strong>{' '}
                {merkleRoot || 'No disponible'}
              </div>
              <div>
                <strong style={{ color: '#0f172a' }}>Ed25519 Signature:</strong>{' '}
                {signature || 'No disponible'}
              </div>
              <div style={{ color: '#475569', fontWeight: '700', paddingTop: '4px' }}>
                Registro TSA: {tsaRecord || 'No registrado'}
              </div>
            </div>
          </section>
        </main>

        <footer style={styles.footer}>
          <button
            type="button"
            onClick={handleClose}
            style={styles.secondaryBtn}
          >
            Cerrar Vista Previa
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            style={{
              ...styles.primaryBtn,
              opacity: isGeneratingPdf ? 0.7 : 1,
              cursor: isGeneratingPdf ? 'wait' : 'pointer'
            }}
          >
            {isGeneratingPdf ? 'Generando PDF...' : 'Imprimir / Guardar PDF Oficial'}
          </button>
        </footer>
      </div>
    </div>
  );
}