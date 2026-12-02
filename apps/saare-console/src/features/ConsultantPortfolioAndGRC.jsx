import React, { useEffect, useMemo, useState } from 'react';
import grcMatrix from '../config/saare_grc_master_matrix_v1.json';

function toSafeText(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (typeof value === 'object') {
    if (typeof value.name === 'string' && value.name.trim()) return value.name;
    if (typeof value.label === 'string' && value.label.trim()) return value.label;
    if (typeof value.title === 'string' && value.title.trim()) return value.title;
    if (typeof value.id === 'string' && value.id.trim()) return value.id;
    try {
      return JSON.stringify(value);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

const UI_THEME = {
  cardBg: '#FFFFFF',
  softBg: '#F8FAFC',
  mutedBarBg: '#E2E8F0',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primaryBtnBg: '#334155',
  primaryBtnText: '#FFFFFF',
  secondaryBtnBg: '#FFFFFF',
  secondaryBtnText: '#1E293B',
  teal: '#0F766E',
  tealBg: '#CCFBF1',
  green: '#15803D',
  greenBg: '#DCFCE7',
  blue: '#1D4ED8',
  blueBg: '#DBEAFE',
  amber: '#B45309',
  amberBg: '#FEF3C7',
  red: '#B91C1C',
  redBg: '#FEE2E2'
};

const PDCA_LABELS = {
  PLAN: 'Planificar (Hallazgo / Riesgo)',
  DO: 'Hacer (Contención / Mitigación)',
  CHECK: 'Verificar (Evidencia / Inclusión)',
  ACT: 'Actuar (Cierre / Estandarización)'
};

function StatusPill({ text, tone = 'neutral' }) {
  const paletteMap = {
    success: { bg: UI_THEME.greenBg, color: UI_THEME.green, border: '#86EFAC' },
    teal: { bg: UI_THEME.tealBg, color: UI_THEME.teal, border: '#99F6E4' },
    blue: { bg: UI_THEME.blueBg, color: UI_THEME.blue, border: '#93C5FD' },
    warning: { bg: UI_THEME.amberBg, color: UI_THEME.amber, border: '#FCD34D' },
    danger: { bg: UI_THEME.redBg, color: UI_THEME.red, border: '#FCA5A5' },
    neutral: { bg: '#F1F5F9', color: '#334155', border: '#CBD5E1' }
  };
  const colors = paletteMap[tone] || paletteMap.neutral;

  return (
    <span
      className="saare-mono"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '0.68rem',
        fontWeight: '700',
        background: colors.bg,
        color: colors.color,
        border: `1px solid ${colors.border}`,
        whiteSpace: 'nowrap'
      }}
    >
      {text}
    </span>
  );
}

function ProgressBar({ value = 0, color = '#0F766E' }) {
  const safeValue = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div
      style={{
        width: '100%',
        height: '8px',
        borderRadius: '999px',
        background: UI_THEME.mutedBarBg,
        overflow: 'hidden'
      }}
    >
      <div
        style={{
          width: `${safeValue}%`,
          height: '100%',
          borderRadius: '999px',
          background: color,
          transition: 'width 0.25s ease'
        }}
      />
    </div>
  );
}

function DonutGauge({ percent = 0, color = '#0F766E' }) {
  const safe = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    <div
      style={{
        width: '44px',
        height: '44px',
        borderRadius: '999px',
        background: `conic-gradient(${color} ${safe * 3.6}deg, ${UI_THEME.mutedBarBg} 0deg)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0
      }}
    >
      <div
        className="saare-mono"
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '999px',
          background: UI_THEME.cardBg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.64rem',
          fontWeight: '700',
          color: UI_THEME.textPrimary
        }}
      >
        {safe}%
      </div>
    </div>
  );
}

export default function ConsultantPortfolioAndGRC({
  activeTenantId = '',
  availableTenants = [],
  evidences = [],
  forensicBatch = null,
  inclusionStatusByEvidence = {},
  billingInfo = null,
  tenantMetrics = [],
  customRules = [],
  onSelectTenant,
  onSealBatch,
  onDownloadTsa,
  onExportSoa,
  onExportGrantDossier
}) {
  const [pdcaOverrides, setPdcaOverrides] = useState({});
  const [selectedFramework, setSelectedFramework] = useState('ALL');
  const [exportStatus, setExportStatus] = useState('');

  const resolvedCurrentTenant = String(activeTenantId || '').trim().toUpperCase();

  const scopedEvidences = useMemo(() => {
    const list = Array.isArray(evidences) ? evidences : [];
    return list.filter((item) => {
      const evTenant = String(
        item?.tenant || item?.tenantId || item?.tenant_id || item?.rawJson?.tenant_id || ''
      )
        .trim()
        .toUpperCase();
      return !resolvedCurrentTenant || !evTenant || evTenant === resolvedCurrentTenant;
    });
  }, [evidences, resolvedCurrentTenant]);

  const scopedBatch = useMemo(() => {
    if (!forensicBatch) return null;
    const batchTenant = String(
      forensicBatch?.tenant || forensicBatch?.tenantId || forensicBatch?.tenant_id || ''
    )
      .trim()
      .toUpperCase();
    if (resolvedCurrentTenant && batchTenant && batchTenant !== resolvedCurrentTenant) {
      return null;
    }
    return forensicBatch;
  }, [forensicBatch, resolvedCurrentTenant]);

  const verifiedProofsCount = useMemo(() => {
    const ids = new Set(scopedEvidences.map((ev) => ev.id));
    return Object.entries(inclusionStatusByEvidence || {}).filter(
      ([id, status]) => (!ids.size || ids.has(id)) && status === 'VERIFIED'
    ).length;
  }, [inclusionStatusByEvidence, scopedEvidences]);

  const tenants = useMemo(() => {
    const map = new Map();

    (Array.isArray(availableTenants) ? availableTenants : []).forEach((item) => {
      const id =
        typeof item === 'string'
          ? item.trim().toUpperCase()
          : String(item?.id || item?.tenantId || '').trim().toUpperCase();
      if (!id) return;
      map.set(id, {
        tenantId: id,
        clientName: typeof item === 'object' && item?.name ? item.name : id,
        routeMode: 'CLOUD_EDGE',
        iso42001Score: 0,
        ccnStic863Score: 0,
        merkleSealed: false,
        verifiedProofs: '0 / 0',
        lastBatchId: 'SIN_LOTE_SELLADO',
        tsaStatus: 'PENDIENTE'
      });
    });

    (Array.isArray(tenantMetrics) ? tenantMetrics : []).forEach((row) => {
      const id = String(row?.tenant_id || '').trim().toUpperCase();
      if (!id) return;
      const prev = map.get(id) || {
        tenantId: id,
        clientName: id,
        routeMode: 'CLOUD_EDGE',
        iso42001Score: 0,
        ccnStic863Score: 0,
        merkleSealed: false,
        verifiedProofs: '0 / 0',
        lastBatchId: 'SIN_LOTE_SELLADO',
        tsaStatus: 'PENDIENTE'
      };
      map.set(id, {
        ...prev,
        routeMode: row?.route_mode || prev.routeMode
      });
    });

    if (resolvedCurrentTenant && !map.has(resolvedCurrentTenant)) {
      map.set(resolvedCurrentTenant, {
        tenantId: resolvedCurrentTenant,
        clientName: billingInfo?.companyName || resolvedCurrentTenant,
        routeMode: 'CLOUD_EDGE',
        iso42001Score: 0,
        ccnStic863Score: 0,
        merkleSealed: false,
        verifiedProofs: '0 / 0',
        lastBatchId: 'SIN_LOTE_SELLADO',
        tsaStatus: 'PENDIENTE'
      });
    }

    if (resolvedCurrentTenant && map.has(resolvedCurrentTenant)) {
      const current = map.get(resolvedCurrentTenant);
      const totalEv = scopedEvidences.length;
      const deniedEv = scopedEvidences.filter(
        (e) => e?.decision === 'DENY' || e?.verdict === 'RECHAZADO'
      ).length;
      const metricRow = Array.isArray(tenantMetrics)
        ? tenantMetrics.find((m) => String(m?.tenant_id || '').toUpperCase() === resolvedCurrentTenant)
        : null;

      const rulesBonus = Math.min(20, (Array.isArray(customRules) ? customRules.length : 0) * 5);
      const isSealed = Boolean(
        scopedBatch?.batchId ||
          scopedBatch?.merkleRoot ||
          scopedBatch?.timestampSeal?.status === 'SEALED'
      );
      const dynamicIsoScore =
        totalEv === 0 && !isSealed && rulesBonus === 0
          ? 0
          : Math.min(100, rulesBonus + (totalEv > 0 ? 40 : 0) + (isSealed ? 30 : 0));
      const dynamicCcnScore =
        totalEv === 0 && !isSealed && rulesBonus === 0
          ? 0
          : Math.min(
              100,
              rulesBonus + (deniedEv > 0 ? 35 : 0) + (scopedBatch?.timestampSeal ? 35 : 0)
            );

      const leafTotal = Number(scopedBatch?.leafCount ?? metricRow?.total_prompts ?? totalEv ?? 0);
      const proofText = `${verifiedProofsCount} / ${leafTotal || totalEv}`;

      map.set(resolvedCurrentTenant, {
        ...current,
        clientName: billingInfo?.companyName || current.clientName,
        routeMode: billingInfo?.routeMode || metricRow?.route_mode || current.routeMode,
        iso42001Score: dynamicIsoScore,
        ccnStic863Score: dynamicCcnScore,
        merkleSealed: isSealed,
        lastBatchId: scopedBatch?.batchId || 'SIN_LOTE_SELLADO',
        verifiedProofs: proofText,
        evidencesCount: totalEv || leafTotal,
        tsaStatus:
          scopedBatch?.timestampSeal?.status ||
          scopedBatch?.assuranceLevel ||
          (isSealed ? 'SELLADO' : 'PENDIENTE')
      });
    }

    return Array.from(map.values());
  }, [
    availableTenants,
    tenantMetrics,
    resolvedCurrentTenant,
    billingInfo,
    scopedEvidences,
    scopedBatch,
    customRules,
    verifiedProofsCount
  ]);

  useEffect(() => {
    setExportStatus('');
  }, [resolvedCurrentTenant]);

  const activeTenant = useMemo(
    () =>
      tenants.find((t) => t.tenantId === resolvedCurrentTenant) ||
      tenants[0] || {
        tenantId: resolvedCurrentTenant || 'SIN_TENANT',
        clientName: resolvedCurrentTenant || 'Sin tenant activo',
        routeMode: 'CLOUD_EDGE',
        iso42001Score: 0,
        ccnStic863Score: 0,
        merkleSealed: false,
        verifiedProofs: '0 / 0',
        lastBatchId: 'SIN_LOTE_SELLADO',
        tsaStatus: 'PENDIENTE'
      },
    [tenants, resolvedCurrentTenant]
  );

  const tenantIncidents = useMemo(() => {
    return scopedEvidences
      .filter((ev) => ev?.decision === 'DENY' || ev?.verdict === 'RECHAZADO')
      .slice(0, 8)
      .map((ev, idx) => {
        const id = toSafeText(ev?.evidenceId || ev?.id, `NC-L7-${idx + 1}`);
        const baseStage = pdcaOverrides[id]?.pdcaStage || 'PLAN';
        return {
          id,
          tenantId: resolvedCurrentTenant || activeTenant.tenantId,
          controlId: ev?.cat === 'PII_DETECTED' ? 'SAARE-GRC-02' : 'SAARE-GRC-03',
          title: toSafeText(ev?.prompt, `Bloqueo L7 (${toSafeText(ev?.cat, 'DENY')})`),
          decision: 'DENY',
          pdcaStage: baseStage,
          owner: 'Responsable Seguridad / DPO',
          updatedAt: pdcaOverrides[id]?.updatedAt || ev?.rawTimestamp || new Date().toISOString()
        };
      });
  }, [scopedEvidences, resolvedCurrentTenant, activeTenant.tenantId, pdcaOverrides]);

  const filteredControls = useMemo(() => {
    const controlsList = Array.isArray(grcMatrix?.controls) ? grcMatrix.controls : [];
    if (selectedFramework === 'ALL') return controlsList;
    const keyMap = {
      ISO42001: 'iso42001',
      AI_ACT: 'aiAct',
      CCN: 'ccnStic863',
      RGPD: 'rgpd',
      ISO27037: 'iso27037',
      DORA: 'dora'
    };
    const field = keyMap[selectedFramework];
    return controlsList.filter(
      (ctrl) => Array.isArray(ctrl?.mappings?.[field]) && ctrl.mappings[field].length > 0
    );
  }, [selectedFramework]);

  const advancePdcaStage = (incidentId, currentStage) => {
    const order = ['PLAN', 'DO', 'CHECK', 'ACT'];
    const nextIndex = Math.min(order.indexOf(currentStage) + 1, order.length - 1);
    setPdcaOverrides((prev) => ({
      ...prev,
      [incidentId]: {
        pdcaStage: order[nextIndex],
        updatedAt: new Date().toISOString()
      }
    }));
  };

  const merkleRequiredForExport = Boolean(
    grcMatrix?.consultantWorkflow?.merkleBatchRequiredForGrantExport
  );
  const exportBlockedByMerkle = merkleRequiredForExport && !activeTenant.merkleSealed;

  const handleExportDossier = (kind) => {
    if (exportBlockedByMerkle) {
      setExportStatus(
        `Bloqueado por regla GRC: el tenant ${activeTenant.tenantId} aún no tiene un lote Merkle sellado para exportar ${kind}.`
      );
      return;
    }

    if (kind === 'SOA_ISO42001' && typeof onExportSoa === 'function') {
      onExportSoa();
      setExportStatus(`Exportada SoA ISO 42001 para ${activeTenant.tenantId}.`);
      return;
    }

    if (kind === 'DOSSIER_SUBVENCIONES' && typeof onExportGrantDossier === 'function') {
      onExportGrantDossier();
      setExportStatus(`Abierto dossier de subvenciones para ${activeTenant.tenantId}.`);
      return;
    }

    const payload = {
      exportType: kind,
      standard: toSafeText(grcMatrix?.standard),
      governanceVersion: toSafeText(grcMatrix?.governanceVersion),
      legalGovernance: grcMatrix?.legalGovernance || null,
      tenant: activeTenant,
      forensicBatch: scopedBatch || null,
      openIncidents: tenantIncidents,
      controlsMapped: filteredControls,
      exportedAt: new Date().toISOString()
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SAARE_${kind}_${activeTenant.tenantId}.json`;
    a.click();
    URL.revokeObjectURL(url);

    setExportStatus(
      `Exportado ${kind} para ${activeTenant.tenantId} (Lote: ${activeTenant.lastBatchId}, Pruebas: ${activeTenant.verifiedProofs}).`
    );
  };

  const cardStyle = {
    background: UI_THEME.cardBg,
    border: `1px solid ${UI_THEME.border}`,
    borderRadius: '12px',
    padding: '16px 18px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)'
  };

  const primaryBtnStyle = {
    padding: '7px 13px',
    borderRadius: '8px',
    background: UI_THEME.primaryBtnBg,
    color: UI_THEME.primaryBtnText,
    border: `1px solid ${UI_THEME.primaryBtnBg}`,
    fontSize: '0.74rem',
    fontWeight: '600',
    cursor: 'pointer'
  };

  const secondaryBtnStyle = {
    padding: '7px 13px',
    borderRadius: '8px',
    background: UI_THEME.secondaryBtnBg,
    color: UI_THEME.secondaryBtnText,
    border: `1px solid ${UI_THEME.borderStrong}`,
    fontSize: '0.74rem',
    fontWeight: '600',
    cursor: 'pointer'
  };

  const disabledBtnStyle = {
    padding: '7px 13px',
    borderRadius: '8px',
    background: UI_THEME.mutedBarBg,
    color: UI_THEME.textMuted,
    border: `1px solid ${UI_THEME.border}`,
    fontSize: '0.74rem',
    fontWeight: '600',
    cursor: 'not-allowed'
  };

  const pdcaToneMap = {
    PLAN: 'warning',
    DO: 'blue',
    CHECK: 'teal',
    ACT: 'success'
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
      {/* Cartera de Clientes (Multi-Tenant) */}
      <div style={cardStyle}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginBottom: '14px'
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '0.96rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              Cartera de Clientes (Multi-Tenant)
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: UI_THEME.textSecondary }}>
              Seguimiento de cumplimiento, modo de ejecución y estado de sellado por cliente
            </p>
          </div>
          <StatusPill
            text={`${toSafeText(grcMatrix?.standard)} v${toSafeText(grcMatrix?.governanceVersion)}`}
            tone="teal"
          />
        </div>

        {tenants.length === 0 ? (
          <div
            style={{
              padding: '14px',
              borderRadius: '10px',
              background: UI_THEME.softBg,
              border: `1px solid ${UI_THEME.border}`,
              fontSize: '0.76rem',
              color: UI_THEME.textSecondary
            }}
          >
            No hay tenants activos en la sesión actual. Selecciona o aprovisiona un tenant para ver su estado.
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: '12px'
            }}
          >
            {tenants.map((t) => {
              const isSelected = t.tenantId === activeTenant.tenantId;
              return (
                <div
                  key={t.tenantId}
                  onClick={() => onSelectTenant && onSelectTenant(t.tenantId)}
                  style={{
                    border: `1px solid ${isSelected ? '#0F766E' : UI_THEME.border}`,
                    background: isSelected ? UI_THEME.softBg : UI_THEME.cardBg,
                    borderRadius: '10px',
                    padding: '14px',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: '700', fontSize: '0.84rem', color: UI_THEME.textPrimary }}>
                        {toSafeText(t.clientName)}
                      </div>
                      <div className="saare-mono" style={{ fontSize: '0.7rem', color: UI_THEME.textMuted, marginTop: '2px' }}>
                        {toSafeText(t.tenantId)} · {toSafeText(t.routeMode)}
                      </div>
                    </div>
                    <StatusPill
                      text={t.merkleSealed ? `SELLADO (${t.tsaStatus})` : 'PENDIENTE SELLADO'}
                      tone={t.merkleSealed ? 'success' : 'warning'}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', marginBottom: '4px' }}>
                          <span style={{ color: UI_THEME.textSecondary, fontWeight: '600' }}>ISO/IEC 42001</span>
                          <strong className="saare-mono" style={{ color: UI_THEME.textPrimary }}>
                            {toSafeText(t.iso42001Score)}%
                          </strong>
                        </div>
                        <ProgressBar value={t.iso42001Score} color="#0F766E" />
                      </div>
                      <DonutGauge percent={t.iso42001Score} color="#0F766E" />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', marginBottom: '4px' }}>
                          <span style={{ color: UI_THEME.textSecondary, fontWeight: '600' }}>CCN-STIC 863</span>
                          <strong className="saare-mono" style={{ color: UI_THEME.textPrimary }}>
                            {toSafeText(t.ccnStic863Score)}%
                          </strong>
                        </div>
                        <ProgressBar value={t.ccnStic863Score} color="#16A34A" />
                      </div>
                      <DonutGauge percent={t.ccnStic863Score} color="#16A34A" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* No Conformidades y Acciones Correctivas (PDCA) */}
      <div style={cardStyle}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: '12px'
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '0.96rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              No Conformidades y Acciones Correctivas (PDCA) — {toSafeText(activeTenant.tenantId)}
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: UI_THEME.textSecondary }}>
              Trazabilidad de bloqueos DENY y hallazgos gestionados por el técnico de calidad
            </p>
          </div>
          <StatusPill text={`${tenantIncidents.length} registro(s)`} tone="neutral" />
        </div>

        {tenantIncidents.length === 0 ? (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '10px',
              background: UI_THEME.softBg,
              border: `1px solid ${UI_THEME.border}`,
              fontSize: '0.75rem',
              color: UI_THEME.textSecondary
            }}
          >
            No hay bloqueos DENY ni incidencias PDCA registradas para este tenant.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {tenantIncidents.map((inc) => (
              <div
                key={inc.id}
                style={{
                  border: `1px solid ${UI_THEME.border}`,
                  background: UI_THEME.softBg,
                  borderRadius: '10px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px'
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <StatusPill text={`${toSafeText(inc.id)} · ${toSafeText(inc.decision)}`} tone="danger" />
                    <span className="saare-mono" style={{ fontSize: '0.72rem', fontWeight: '700', color: UI_THEME.textSecondary }}>
                      {toSafeText(inc.controlId)}
                    </span>
                  </div>
                  <div style={{ fontWeight: '700', fontSize: '0.82rem', color: UI_THEME.textPrimary, marginTop: '2px' }}>
                    {toSafeText(inc.title)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: UI_THEME.textMuted }}>
                    Responsable: {toSafeText(inc.owner)}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <StatusPill
                    text={toSafeText(PDCA_LABELS[inc.pdcaStage], inc.pdcaStage)}
                    tone={pdcaToneMap[inc.pdcaStage] || 'neutral'}
                  />
                  {inc.pdcaStage !== 'ACT' && (
                    <button
                      type="button"
                      onClick={() => advancePdcaStage(inc.id, inc.pdcaStage)}
                      style={primaryBtnStyle}
                    >
                      Avanzar PDCA
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Matriz Normativa GRC y Justificación de Subvenciones */}
      <div style={cardStyle}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            marginBottom: '14px'
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: '0.96rem', fontWeight: '700', color: UI_THEME.textPrimary }}>
              Matriz Normativa GRC y Justificación de Subvenciones
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: UI_THEME.textSecondary }}>
              Lote activo: <code className="saare-mono">{toSafeText(activeTenant.lastBatchId)}</code> · Pruebas verificadas:{' '}
              <strong className="saare-mono">{toSafeText(activeTenant.verifiedProofs)}</strong>
              {merkleRequiredForExport && !activeTenant.merkleSealed
                ? ' · Requiere lote Merkle sellado para exportar expedientes de ayuda'
                : ''}
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {typeof onSealBatch === 'function' && (
              <button type="button" onClick={() => onSealBatch()} style={primaryBtnStyle}>
                Sellar Lote Merkle
              </button>
            )}
            {scopedBatch?.timestampSeal?.tsrBase64 && typeof onDownloadTsa === 'function' && (
              <button type="button" onClick={() => onDownloadTsa()} style={secondaryBtnStyle}>
                Descargar Sello (.tsr)
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExportDossier('SOA_ISO42001')}
              style={exportBlockedByMerkle ? disabledBtnStyle : secondaryBtnStyle}
            >
              Exportar SoA ISO 42001 (.JSON)
            </button>
            <button
              type="button"
              onClick={() => handleExportDossier('DOSSIER_SUBVENCIONES')}
              style={exportBlockedByMerkle ? disabledBtnStyle : primaryBtnStyle}
            >
              Exportar Dossier Subvención (.JSON)
            </button>
          </div>
        </div>

        {exportStatus && (
          <div
            style={{
              background: exportBlockedByMerkle ? UI_THEME.amberBg : UI_THEME.blueBg,
              border: `1px solid ${exportBlockedByMerkle ? '#FCD34D' : '#93C5FD'}`,
              color: exportBlockedByMerkle ? UI_THEME.amber : UI_THEME.blue,
              borderRadius: '10px',
              padding: '10px 14px',
              fontSize: '0.76rem',
              fontWeight: '600',
              marginBottom: '12px'
            }}
          >
            {toSafeText(exportStatus)}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '12px' }}>
          {[
            ['ALL', 'Todos los marcos'],
            ['ISO42001', 'ISO/IEC 42001'],
            ['AI_ACT', 'EU AI Act'],
            ['RGPD', 'RGPD / LOPDGDD'],
            ['CCN', 'CCN-STIC 863'],
            ['ISO27037', 'ISO 27037'],
            ['DORA', 'DORA']
          ].map(([key, label]) => {
            const active = selectedFramework === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedFramework(key)}
                style={{
                  padding: '6px 11px',
                  borderRadius: '8px',
                  fontSize: '0.72rem',
                  fontWeight: '600',
                  cursor: 'pointer',
                  background: active ? UI_THEME.primaryBtnBg : UI_THEME.secondaryBtnBg,
                  color: active ? UI_THEME.primaryBtnText : UI_THEME.secondaryBtnText,
                  border: `1px solid ${active ? UI_THEME.primaryBtnBg : UI_THEME.borderStrong}`
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: '0.74rem',
              textAlign: 'left'
            }}
          >
            <thead>
              <tr style={{ borderBottom: `1px solid ${UI_THEME.borderStrong}`, color: UI_THEME.textMuted }}>
                <th style={{ padding: '8px 10px' }}>Control</th>
                <th style={{ padding: '8px 10px' }}>Dominio</th>
                <th style={{ padding: '8px 10px' }}>Modo</th>
                <th style={{ padding: '8px 10px' }}>Evidencia requerida</th>
                <th style={{ padding: '8px 10px' }}>Argumento para subvención / auditoría</th>
              </tr>
            </thead>
            <tbody>
              {filteredControls.map((ctrl, ctrlIdx) => (
                <tr
                  key={toSafeText(ctrl?.controlId, String(ctrlIdx))}
                  style={{ borderBottom: `1px solid ${UI_THEME.border}`, verticalAlign: 'top' }}
                >
                  <td className="saare-mono" style={{ padding: '10px', fontWeight: '700', whiteSpace: 'nowrap', color: UI_THEME.textPrimary }}>
                    {toSafeText(ctrl?.controlId)}
                  </td>
                  <td style={{ padding: '10px', fontWeight: '600', color: UI_THEME.textPrimary }}>
                    {toSafeText(ctrl?.domain)}
                  </td>
                  <td style={{ padding: '10px', whiteSpace: 'nowrap' }}>
                    <StatusPill text={toSafeText(ctrl?.enforcementMode)} tone="blue" />
                  </td>
                  <td style={{ padding: '10px', color: UI_THEME.textSecondary }}>
                    <ul style={{ margin: 0, paddingLeft: '16px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      {(Array.isArray(ctrl?.requiredEvidence) ? ctrl.requiredEvidence : []).map(
                        (ev, idx) => (
                          <li key={idx}>{toSafeText(ev)}</li>
                        )
                      )}
                    </ul>
                  </td>
                  <td style={{ padding: '10px', color: UI_THEME.textSecondary, lineHeight: 1.45 }}>
                    {toSafeText(ctrl?.grantJustificationNote)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}