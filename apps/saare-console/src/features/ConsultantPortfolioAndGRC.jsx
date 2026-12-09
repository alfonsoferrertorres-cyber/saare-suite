import React, { useState, useMemo } from 'react';
import { GRC_MASTER_MATRIX } from '../config/grcMasterMatrix';
import { StatusPill, ProgressBar } from '../components/SharedUI';

export default function ConsultantPortfolioAndGRC({
  tenants = [],
  activeTenantId,
  onSelectTenant,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStage, setSelectedStage] = useState('ALL');

  const controls = useMemo(() => {
    return Array.isArray(GRC_MASTER_MATRIX?.controls) ? GRC_MASTER_MATRIX.controls : [];
  }, []);

  const frameworks = useMemo(() => {
    return Array.isArray(GRC_MASTER_MATRIX?.legalGovernance?.frameworks)
      ? GRC_MASTER_MATRIX.legalGovernance.frameworks
      : [];
  }, []);

  const requiresMerkleBatch = Boolean(
    GRC_MASTER_MATRIX?.consultantWorkflow?.merkleBatchRequiredForGrantExport
  );

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      const matchesName =
        !q ||
        String(t.name || '').toLowerCase().includes(q) ||
        String(t.id || '').toLowerCase().includes(q);
      const matchesStage = selectedStage === 'ALL' || t.auditStage === selectedStage;
      return matchesName && matchesStage;
    });
  }, [tenants, searchQuery, selectedStage]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 md:flex-row md:items-center">
        <div>
          <h3 className="text-lg font-bold text-white">
            Cartera Multi-Tenant de Consultoría & Auditoría GRC
          </h3>
          <p className="text-xs text-zinc-400">
            Sincronizado con {GRC_MASTER_MATRIX?.standard || 'SAARE-GRC-MASTER-MATRIX'} v
            {GRC_MASTER_MATRIX?.governanceVersion || '1.0.0'} ({controls.length} controles activos)
            {requiresMerkleBatch ? ' · Lote Merkle obligatorio para exportación de ayudas' : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <label htmlFor="consultant-tenant-search" className="sr-only">
            Buscar organización
          </label>
          <input
            id="consultant-tenant-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar cliente o tenant ID..."
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
          />

          <label htmlFor="consultant-stage-filter" className="sr-only">
            Filtrar por fase
          </label>
          <select
            id="consultant-stage-filter"
            value={selectedStage}
            onChange={(e) => setSelectedStage(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200"
          >
            <option value="ALL">Todas las fases</option>
            <option value="DIAGNOSIS">Diagnóstico</option>
            <option value="IMPLEMENTATION">Despliegue L7</option>
            <option value="CERTIFIED">Auditado / Sellado</option>
          </select>
        </div>
      </div>

      {frameworks.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {frameworks.map((fw) => (
            <span
              key={fw}
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-300"
            >
              {fw}
            </span>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filteredTenants.length === 0 ? (
          <div className="col-span-full rounded-xl border border-zinc-800 bg-zinc-950/60 p-8 text-center text-sm text-zinc-400">
            No se encontraron organizaciones que coincidan con el criterio de búsqueda.
          </div>
        ) : (
          filteredTenants.map((tenant) => {
            const isSelected = String(tenant.id) === String(activeTenantId);
            const complianceScore = Number(tenant.complianceScore ?? 0);

            return (
              <div
                key={tenant.id}
                className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                  isSelected
                    ? 'border-red-500/60 bg-zinc-900/90'
                    : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-white">{tenant.name || tenant.id}</h4>
                      <span className="font-mono text-[11px] text-zinc-400">{tenant.id}</span>
                    </div>
                    <StatusPill status={tenant.status || 'ACTIVE'} />
                  </div>

                  <div className="mt-4">
                    <ProgressBar label="Madurez GRC" value={complianceScore} />
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-zinc-800/80 pt-3">
                  <span className="text-xs text-zinc-400">
                    Plazas:{' '}
                    <strong className="text-zinc-200">
                      {tenant.seatsUsed ?? 0}/{tenant.seatsLimit ?? 5}
                    </strong>
                  </span>
                  {typeof onSelectTenant === 'function' && (
                    <button
                      type="button"
                      onClick={() => onSelectTenant(tenant.id)}
                      className="rounded-lg bg-zinc-800 px-3 py-1 text-xs font-semibold text-zinc-100 hover:bg-red-600 hover:text-white"
                    >
                      {isSelected ? 'Activo' : 'Gestionar'}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}