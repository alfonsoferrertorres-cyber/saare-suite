import React, { useMemo, useState } from 'react';
import grcMatrix from '../../config/saare_grc_master_matrix_v1.json';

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

const INITIAL_TENANTS = [
  {
    tenantId: 'ENTERPRISE',
    clientName: 'Grupo Industrial Norte S.L.',
    routeMode: 'CLOUD_EDGE',
    iso42001Score: 89,
    ccnStic863Score: 92,
    merkleSealed: true,
    verifiedProofs: '81 / 81',
    lastBatchId: 'BATCH-ENTERPRISE-1795989979430',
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
  onSelectTenant
}) {
  const [tenants] = useState(INITIAL_TENANTS);
  const [incidents, setIncidents] = useState(INITIAL_PDCA_INCIDENTS);
  const [selectedFramework, setSelectedFramework] = useState('ALL');
  const [exportStatus, setExportStatus] = useState('');

  const activeTenant = useMemo(
    () => tenants.find((t) => t.tenantId === activeTenantId) || tenants[0],
    [tenants, activeTenantId]
  );

  const tenantIncidents = useMemo(
    () => incidents.filter((inc) => inc.tenantId === activeTenant.tenantId),
    [incidents, activeTenant]
  );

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

  const advancePdcaStage = (incidentId) => {
    const order = ['PLAN', 'DO', 'CHECK', 'ACT'];
    setIncidents((prev) =>
      prev.map((item) => {
        if (item.id !== incidentId) return item;
        const nextIndex = Math.min(order.indexOf(item.pdcaStage) + 1, order.length - 1);
        return {
          ...item,
          pdcaStage: order[nextIndex],
          updatedAt: new Date().toISOString()
        };
      })
    );
  };

  const handleExportDossier = (kind) => {
    if (
      grcMatrix?.consultantWorkflow?.merkleBatchRequiredForGrantExport &&
      !activeTenant.merkleSealed
    ) {
      setExportStatus(
        `Bloqueado por regla GRC: el tenant ${activeTenant.tenantId} aún no tiene un lote Merkle sellado (RFC 3161) para exportar ${kind}.`
      );
      return;
    }

    const payload = {
      exportType: kind,
      standard: toSafeText(grcMatrix?.standard),
      governanceVersion: toSafeText(grcMatrix?.governanceVersion),
      legalGovernance: grcMatrix?.legalGovernance || null,
      tenant: activeTenant,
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
    <section className="space-y-6 p-4 bg-slate-50 text-slate-900">
      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-semibold">Cartera de Clientes (Multi-Tenant)</h2>
            <p className="text-xs text-slate-500">
              Seguimiento de cumplimiento, modo de ejecución y estado de sellado por cliente
            </p>
          </div>
          <span className="text-xs px-2.5 py-1 rounded bg-slate-100 text-slate-700 font-medium">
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
                className={`border rounded-md p-3 cursor-pointer transition ${
                  isSelected
                    ? 'border-blue-600 bg-blue-50/40'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-sm">{toSafeText(t.clientName)}</p>
                    <p className="text-xs text-slate-500">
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
                    {t.merkleSealed ? 'SELLADO RFC 3161' : 'PENDIENTE SELLADO'}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-slate-50 p-2 rounded border border-slate-100">
                    <span className="text-slate-500">ISO/IEC 42001:</span>{' '}
                    <strong>{toSafeText(t.iso42001Score)}%</strong>
                  </div>
                  <div className="bg-slate-50 p-2 rounded border border-slate-100">
                    <span className="text-slate-500">CCN-STIC 863:</span>{' '}
                    <strong>{toSafeText(t.ccnStic863Score)}%</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-semibold">
              No Conformidades y Acciones Correctivas (PDCA) — {toSafeText(activeTenant.tenantId)}
            </h2>
            <p className="text-xs text-slate-500">
              Trazabilidad de bloqueos DENY y hallazgos gestionados por el técnico de calidad
            </p>
          </div>
          <span className="text-xs text-slate-600">
            {tenantIncidents.length} registro(s) en el tenant activo
          </span>
        </div>

        <div className="space-y-2">
          {tenantIncidents.map((inc) => (
            <div
              key={inc.id}
              className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 rounded-md p-3 text-sm"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-rose-100 text-rose-800">
                    {toSafeText(inc.id)} · {toSafeText(inc.decision)}
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    {toSafeText(inc.controlId)}
                  </span>
                </div>
                <p className="font-medium mt-1">{toSafeText(inc.title)}</p>
                <p className="text-xs text-slate-500">Responsable: {toSafeText(inc.owner)}</p>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs px-2.5 py-1 rounded bg-slate-100 text-slate-800 font-medium">
                  {toSafeText(PDCA_LABELS[inc.pdcaStage], inc.pdcaStage)}
                </span>
                {inc.pdcaStage !== 'ACT' && (
                  <button
                    type="button"
                    onClick={() => advancePdcaStage(inc.id)}
                    className="text-xs px-3 py-1.5 rounded bg-slate-900 text-white hover:bg-slate-800"
                  >
                    Avanzar PDCA
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-semibold">
              Matriz Normativa GRC y Justificación de Subvenciones
            </h2>
            <p className="text-xs text-slate-500">
              Lote activo: <code>{toSafeText(activeTenant.lastBatchId)}</code> · Pruebas verificadas:{' '}
              <strong>{toSafeText(activeTenant.verifiedProofs)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleExportDossier('SOA_ISO42001')}
              className="text-xs px-3 py-2 rounded bg-blue-600 text-white hover:bg-blue-700"
            >
              Exportar SoA ISO 42001 (.JSON)
            </button>
            <button
              type="button"
              onClick={() => handleExportDossier('DOSSIER_SUBVENCIONES')}
              className="text-xs px-3 py-2 rounded bg-emerald-700 text-white hover:bg-emerald-800"
            >
              Exportar Dossier Subvención (.JSON)
            </button>
          </div>
        </div>

        {exportStatus && (
          <div className="mb-4 text-xs p-2.5 rounded bg-slate-100 border border-slate-200 text-slate-800">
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
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedFramework(key)}
              className={`text-xs px-2.5 py-1 rounded border ${
                selectedFramework === key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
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
                  className="border-b border-slate-100 align-top"
                >
                  <td className="py-2.5 pr-3 font-mono font-semibold whitespace-nowrap">
                    {toSafeText(ctrl?.controlId)}
                  </td>
                  <td className="py-2.5 pr-3 font-medium">{toSafeText(ctrl?.domain)}</td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                      {toSafeText(ctrl?.enforcementMode)}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
                      {(Array.isArray(ctrl?.requiredEvidence) ? ctrl.requiredEvidence : []).map(
                        (ev, idx) => (
                          <li key={idx}>{toSafeText(ev)}</li>
                        )
                      )}
                    </ul>
                  </td>
                  <td className="py-2.5 text-slate-600">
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