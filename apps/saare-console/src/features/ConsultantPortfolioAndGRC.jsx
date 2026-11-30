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

const BASELINE_TENANTS = [
  {
    tenantId: 'ENTERPRISE',
    clientName: 'Grupo Industrial Norte S.L.',
    routeMode: 'CLOUD_EDGE',
    iso42001Score: 89,
    ccnStic863Score: 92,
    merkleSealed: false,
    verifiedProofs: '0 / 0',
    lastBatchId: 'SIN_LOTE_SELLADO',
    grantEligibleTag: 'KIT_CONSULTING / ISO-42001'
  },
  {
    tenantId: 'ALFONSO_REGLAS_3_',
    clientName: 'Alfonso Reglas 3 (Entorno Piloto)',
    routeMode: 'LOCAL_SIDECAR',
    iso42001Score: 74,
    ccnStic863Score: 81,
    merkleSealed: false,
    verifiedProofs: '0 / 0',
    lastBatchId: 'SIN_LOTE_SELLADO',
    grantEligibleTag: 'FASE_BORRADOR'
  }
];

const INITIAL_PDCA_INCIDENTS = [
  {
    id: 'NC-104',
    tenantId: 'ENTERPRISE',
    controlId: 'SAARE-GRC-03',
    title: 'Intento de prompt injection / bypass L7',
    decision: 'DENY',
    pdcaStage: 'PLAN',
    owner: 'Consultor Calidad IA',
    updatedAt: '2026-11-29T22:06:22Z'
  },
  {
    id: 'NC-103',
    tenantId: 'ENTERPRISE',
    controlId: 'SAARE-GRC-02',
    title: 'Detección de PII (DNI/IBAN) en entrada ex-ante',
    decision: 'DENY',
    pdcaStage: 'DO',
    owner: 'DPO / Responsable Seguridad',
    updatedAt: '2026-11-29T21:54:47Z'
  },
  {
    id: 'NC-102',
    tenantId: 'ALFONSO_REGLAS_3_',
    controlId: 'SAARE-GRC-05',
    title: 'Lote Merkle pendiente de sellado RFC 3161 y pruebas de inclusión',
    decision: 'DENY',
    pdcaStage: 'CHECK',
    owner: 'Auditor Técnico',
    updatedAt: '2026-11-29T23:39:48Z'
  }
];

const PDCA_LABELS = {
  PLAN: 'Planificar (Hallazgo / Riesgo)',
  DO: 'Hacer (Contención / Mitigación)',
  CHECK: 'Verificar (Evidencia / Inclusión)',
  ACT: 'Actuar (Cierre / Estandarización)'
};

export default function ConsultantPortfolioAndGRC({
  activeTenantId = 'ENTERPRISE',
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

  const resolvedCurrentTenant = String(activeTenantId || '').trim().toUpperCase() || 'ENTERPRISE';

  const scopedEvidences = useMemo(() => {
    const list = Array.isArray(evidences) ? evidences : [];
    return list.filter((item) => {
      const evTenant = String(
        item?.tenant || item?.tenantId || item?.tenant_id || item?.rawJson?.tenant_id || ''
      )
        .trim()
        .toUpperCase();
      return !evTenant || evTenant === resolvedCurrentTenant;
    });
  }, [evidences, resolvedCurrentTenant]);

  const scopedBatch = useMemo(() => {
    if (!forensicBatch) return null;
    const batchTenant = String(
      forensicBatch?.tenant || forensicBatch?.tenantId || forensicBatch?.tenant_id || ''
    )
      .trim()
      .toUpperCase();
    if (batchTenant && batchTenant !== resolvedCurrentTenant) {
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
    BASELINE_TENANTS.forEach((t) => map.set(t.tenantId, { ...t }));

    (Array.isArray(availableTenants) ? availableTenants : []).forEach((item) => {
      const id =
        typeof item === 'string'
          ? item.trim().toUpperCase()
          : String(item?.id || item?.tenantId || '').trim().toUpperCase();
      if (!id) return;
      const existing = map.get(id) || {
        tenantId: id,
        clientName: typeof item === 'object' && item?.name ? item.name : id,
        routeMode: 'CLOUD_EDGE',
        iso42001Score: 80,
        ccnStic863Score: 84,
        merkleSealed: false,
        verifiedProofs: '0 / 0',
        lastBatchId: 'SIN_LOTE_SELLADO',
        grantEligibleTag: 'ACTIVO'
      };
      map.set(id, existing);
    });

    if (!map.has(resolvedCurrentTenant)) {
      map.set(resolvedCurrentTenant, {
        tenantId: resolvedCurrentTenant,
        clientName: billingInfo?.companyName || resolvedCurrentTenant,
        routeMode: 'CLOUD_EDGE',
        iso42001Score: 82,
        ccnStic863Score: 85,
        merkleSealed: false,
        verifiedProofs: '0 / 0',
        lastBatchId: 'SIN_LOTE_SELLADO',
        grantEligibleTag: billingInfo?.planId || 'STANDARD'
      });
    }

    const current = map.get(resolvedCurrentTenant);
    const totalEv = scopedEvidences.length;
    const deniedEv = scopedEvidences.filter(
      (e) => e?.decision === 'DENY' || e?.verdict === 'RECHAZADO'
    ).length;
    const metricRow = Array.isArray(tenantMetrics)
      ? tenantMetrics.find((m) => String(m?.tenant_id || '').toUpperCase() === resolvedCurrentTenant)
      : null;

    const rulesBonus = Math.min(10, (Array.isArray(customRules) ? customRules.length : 0) * 2);
    const dynamicIsoScore = Math.min(
      99,
      Math.max(
        current.iso42001Score,
        70 + rulesBonus + (totalEv > 0 ? 5 : 0) + (scopedBatch?.merkleRoot ? 4 : 0)
      )
    );
    const dynamicCcnScore = Math.min(
      99,
      Math.max(
        current.ccnStic863Score,
        75 + rulesBonus + (deniedEv > 0 ? 4 : 0) + (scopedBatch?.timestampSeal ? 5 : 0)
      )
    );

    const isSealed = Boolean(scopedBatch?.batchId || scopedBatch?.merkleRoot);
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

    return Array.from(map.values());
  }, [
    availableTenants,
    resolvedCurrentTenant,
    billingInfo,
    scopedEvidences,
    scopedBatch,
    tenantMetrics,
    customRules,
    verifiedProofsCount
  ]);

  useEffect(() => {
    setExportStatus('');
  }, [resolvedCurrentTenant]);

  const activeTenant = useMemo(
    () => tenants.find((t) => t.tenantId === resolvedCurrentTenant) || tenants[0],
    [tenants, resolvedCurrentTenant]
  );

  const tenantIncidents = useMemo(() => {
    const denyFromEvidences = scopedEvidences
      .filter((ev) => ev?.decision === 'DENY' || ev?.verdict === 'RECHAZADO')
      .slice(0, 8)
      .map((ev, idx) => {
        const id = toSafeText(ev?.evidenceId || ev?.id, `NC-L7-${idx + 1}`);
        const baseStage = pdcaOverrides[id]?.pdcaStage || 'PLAN';
        return {
          id,
          tenantId: resolvedCurrentTenant,
          controlId: ev?.cat === 'PII_DETECTED' ? 'SAARE-GRC-02' : 'SAARE-GRC-03',
          title: toSafeText(ev?.prompt, `Bloqueo L7 (${toSafeText(ev?.cat, 'DENY')})`),
          decision: 'DENY',
          pdcaStage: baseStage,
          owner: 'Responsable Seguridad / DPO',
          updatedAt: pdcaOverrides[id]?.updatedAt || ev?.rawTimestamp || new Date().toISOString()
        };
      });

    if (denyFromEvidences.length > 0) {
      return denyFromEvidences;
    }

    return INITIAL_PDCA_INCIDENTS.filter((inc) => inc.tenantId === activeTenant.tenantId).map((inc) => ({
      ...inc,
      pdcaStage: pdcaOverrides[inc.id]?.pdcaStage || inc.pdcaStage,
      updatedAt: pdcaOverrides[inc.id]?.updatedAt || inc.updatedAt
    }));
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

  const handleExportDossier = (kind) => {
    if (
      grcMatrix?.consultantWorkflow?.merkleBatchRequiredForGrantExport &&
      !activeTenant.merkleSealed
    ) {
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

  return (
    <section
      style={{ backgroundColor: '#F6F6F5', borderColor: '#B5B7B9', color: '#1A1D20' }}
      className="space-y-6 p-4 rounded-xl border"
    >
      <div
        style={{ backgroundColor: '#FFFFFF', borderColor: '#B5B7B9' }}
        className="border rounded-lg p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-semibold">Cartera de Clientes (Multi-Tenant)</h2>
            <p className="text-xs" style={{ color: '#4A5258' }}>
              Seguimiento de cumplimiento, modo de ejecución y estado de sellado por cliente
            </p>
          </div>
          <span
            style={{ backgroundColor: '#E4E2DC', color: '#1A1D20' }}
            className="text-xs px-2.5 py-1 rounded font-medium"
          >
            Estándar: {toSafeText(grcMatrix?.standard)} v{toSafeText(grcMatrix?.governanceVersion)}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {tenants.map((t) => {
            const isSelected = t.tenantId === activeTenant.tenantId;
            return (
              <div
                key={t.tenantId}
                onClick={() => onSelectTenant && onSelectTenant(t.tenantId)}
                style={{
                  borderColor: isSelected ? '#4A5258' : '#B5B7B9',
                  backgroundColor: isSelected ? '#E4E2DC' : '#F6F6F5'
                }}
                className="border rounded-md p-3 cursor-pointer transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-sm">{toSafeText(t.clientName)}</p>
                    <p className="text-xs" style={{ color: '#4A5258' }}>
                      Tenant: <code>{toSafeText(t.tenantId)}</code> · Ruta: {toSafeText(t.routeMode)}
                    </p>
                  </div>
                  <span
                    className={`text-xs px-2 py-0.5 rounded font-medium ${
                      t.merkleSealed
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {t.merkleSealed ? `SELLADO (${t.tsaStatus})` : 'PENDIENTE SELLADO'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div
                    style={{ backgroundColor: '#FFFFFF', borderColor: '#C8CCD1' }}
                    className="p-2 rounded border"
                  >
                    <span style={{ color: '#4A5258' }}>ISO/IEC 42001:</span>{' '}
                    <strong>{toSafeText(t.iso42001Score)}%</strong>
                  </div>
                  <div
                    style={{ backgroundColor: '#FFFFFF', borderColor: '#C8CCD1' }}
                    className="p-2 rounded border"
                  >
                    <span style={{ color: '#4A5258' }}>CCN-STIC 863:</span>{' '}
                    <strong>{toSafeText(t.ccnStic863Score)}%</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div
        style={{ backgroundColor: '#FFFFFF', borderColor: '#B5B7B9' }}
        className="border rounded-lg p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-semibold">
              No Conformidades y Acciones Correctivas (PDCA) — {toSafeText(activeTenant.tenantId)}
            </h2>
            <p className="text-xs" style={{ color: '#4A5258' }}>
              Trazabilidad de bloqueos DENY y hallazgos gestionados por el técnico de calidad
            </p>
          </div>
          <span className="text-xs" style={{ color: '#4A5258' }}>
            {tenantIncidents.length} registro(s) en el tenant activo
          </span>
        </div>

        <div className="space-y-2">
          {tenantIncidents.map((inc) => (
            <div
              key={inc.id}
              style={{ borderColor: '#B5B7B9', backgroundColor: '#F6F6F5' }}
              className="flex flex-wrap items-center justify-between gap-3 border rounded-md p-3 text-sm"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                    {toSafeText(inc.id)} · {toSafeText(inc.decision)}
                  </span>
                  <span className="text-xs font-medium" style={{ color: '#4A5258' }}>
                    {toSafeText(inc.controlId)}
                  </span>
                </div>
                <p className="font-medium mt-1">{toSafeText(inc.title)}</p>
                <p className="text-xs" style={{ color: '#4A5258' }}>
                  Responsable: {toSafeText(inc.owner)}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: '#E4E2DC', color: '#1A1D20' }}
                  className="text-xs px-2.5 py-1 rounded font-medium"
                >
                  {toSafeText(PDCA_LABELS[inc.pdcaStage], inc.pdcaStage)}
                </span>
                {inc.pdcaStage !== 'ACT' && (
                  <button
                    type="button"
                    onClick={() => advancePdcaStage(inc.id, inc.pdcaStage)}
                    style={{ backgroundColor: '#4A5258', color: '#F6F6F5' }}
                    className="text-xs px-3 py-1.5 rounded font-semibold"
                  >
                    Avanzar PDCA
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div
        style={{ backgroundColor: '#FFFFFF', borderColor: '#B5B7B9' }}
        className="border rounded-lg p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-semibold">
              Matriz Normativa GRC y Justificación de Subvenciones
            </h2>
            <p className="text-xs" style={{ color: '#4A5258' }}>
              Lote activo: <code>{toSafeText(activeTenant.lastBatchId)}</code> · Pruebas verificadas:{' '}
              <strong>{toSafeText(activeTenant.verifiedProofs)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {typeof onSealBatch === 'function' && (
              <button
                type="button"
                onClick={() => onSealBatch()}
                style={{ backgroundColor: '#4A5258', color: '#F6F6F5' }}
                className="text-xs px-3 py-2 rounded font-semibold"
              >
                Sellar Lote Merkle
              </button>
            )}
            {scopedBatch?.timestampSeal?.tsrBase64 && typeof onDownloadTsa === 'function' && (
              <button
                type="button"
                onClick={() => onDownloadTsa()}
                style={{ backgroundColor: '#1A1D20', color: '#F6F6F5' }}
                className="text-xs px-3 py-2 rounded font-semibold"
              >
                Descargar Sello (.tsr)
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExportDossier('SOA_ISO42001')}
              style={{ backgroundColor: '#E4E2DC', color: '#1A1D20', borderColor: '#4A5258' }}
              className="text-xs px-3 py-2 rounded border font-semibold"
            >
              Exportar SoA ISO 42001 (.JSON)
            </button>
            <button
              type="button"
              onClick={() => handleExportDossier('DOSSIER_SUBVENCIONES')}
              style={{ backgroundColor: '#4A5258', color: '#F6F6F5' }}
              className="text-xs px-3 py-2 rounded font-semibold"
            >
              Exportar Dossier Subvención (.JSON)
            </button>
          </div>
        </div>

        {exportStatus && (
          <div
            style={{ backgroundColor: '#E4E2DC', borderColor: '#B5B7B9', color: '#1A1D20' }}
            className="mb-4 text-xs p-2.5 rounded border"
          >
            {toSafeText(exportStatus)}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 mb-3">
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
                  backgroundColor: active ? '#4A5258' : '#FFFFFF',
                  color: active ? '#F6F6F5' : '#1A1D20',
                  borderColor: active ? '#1A1D20' : '#B5B7B9'
                }}
                className="text-xs px-2.5 py-1 rounded border font-medium"
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ borderColor: '#B5B7B9', color: '#4A5258' }} className="border-b">
                <th className="py-2 pr-3">Control</th>
                <th className="py-2 pr-3">Dominio</th>
                <th className="py-2 pr-3">Modo</th>
                <th className="py-2 pr-3">Evidencia requerida</th>
                <th className="py-2">Argumento para subvención / auditoría</th>
              </tr>
            </thead>
            <tbody>
              {filteredControls.map((ctrl, ctrlIdx) => (
                <tr
                  key={toSafeText(ctrl?.controlId, String(ctrlIdx))}
                  style={{ borderColor: '#E4E2DC' }}
                  className="border-b align-top"
                >
                  <td className="py-2.5 pr-3 font-mono font-semibold whitespace-nowrap">
                    {toSafeText(ctrl?.controlId)}
                  </td>
                  <td className="py-2.5 pr-3 font-medium">{toSafeText(ctrl?.domain)}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      style={{ backgroundColor: '#E4E2DC', color: '#1A1D20' }}
                      className="px-2 py-0.5 rounded font-mono"
                    >
                      {toSafeText(ctrl?.enforcementMode)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <ul style={{ color: '#4A5258' }} className="list-disc pl-4 space-y-0.5">
                      {(Array.isArray(ctrl?.requiredEvidence) ? ctrl.requiredEvidence : []).map(
                        (ev, idx) => (
                          <li key={idx}>{toSafeText(ev)}</li>
                        )
                      )}
                    </ul>
                  </td>
                  <td style={{ color: '#4A5258' }} className="py-2.5">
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