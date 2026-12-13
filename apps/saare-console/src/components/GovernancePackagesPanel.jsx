import React, { useState, useEffect, useCallback } from 'react';
import { saareFetch } from '../services/api/apiService';

export default function GovernancePackagesPanel({ tenantId = 'ENTERPRISE', userEmail = '' }) {
  const [packages, setPackages] = useState([]);
  const [statusFilter, setStatusFilter] = useState('PENDING_SIGN_OFF');
  const [signerEmail, setSignerEmail] = useState(userEmail || '');
  const [humanReviewConfirmed, setHumanReviewConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [signingId, setSigningId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastReceipt, setLastReceipt] = useState(null);

  useEffect(() => {
    if (userEmail) {
      setSignerEmail((prev) => prev || userEmail);
    }
  }, [userEmail]);

  const loadPackages = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({ tenant: tenantId });
      if (statusFilter !== 'ALL') {
        qs.set('status', statusFilter);
      }
      const res = await saareFetch(`/api/v1/packages?${qs.toString()}`, {
        method: 'GET',
        tenantId
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }
      setPackages(Array.isArray(data.packages) ? data.packages : []);
    } catch (err) {
      setErrorMsg(err?.message || 'Error al cargar los paquetes de gobernanza.');
    } finally {
      setLoading(false);
    }
  }, [tenantId, statusFilter]);

  useEffect(() => {
    loadPackages();
  }, [loadPackages]);

  const handleSign = async (pkg) => {
    const cleanEmail = String(signerEmail || pkg.assignee_email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Introduce un correo técnico válido antes de firmar.');
      return;
    }
    if (!humanReviewConfirmed) {
      setErrorMsg('Confirma la revisión técnica humana del paquete antes de emitir la firma.');
      return;
    }

    setSigningId(pkg.id);
    setErrorMsg('');
    const attestedAt = new Date().toISOString();

    try {
      const res = await saareFetch(`/api/v1/packages/${encodeURIComponent(pkg.id)}/sign`, {
        method: 'POST',
        tenantId,
        body: JSON.stringify({
          tenant_id: tenantId,
          tenantId,
          package_id: pkg.id,
          pre_sign_hash: pkg.pre_sign_hash || null,
          technician_email: cleanEmail,
          signer_email: cleanEmail,
          email: cleanEmail,
          human_in_the_loop: true,
          attested_at: attestedAt
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }

      const returnedStatus = String(data.status || data.package?.status || '').toUpperCase();
      const finalHash = data.finalHash || data.package?.final_hash || '';
      const signedAt = data.signedAt || data.package?.signed_at || attestedAt;

      if (returnedStatus && returnedStatus !== 'SIGNED') {
        throw new Error(`El backend devolvió estado "${returnedStatus}" en lugar de "SIGNED".`);
      }

      setLastReceipt({
        id: pkg.id,
        status: returnedStatus || 'SIGNED',
        finalHash,
        signedAt,
        technicianEmail: cleanEmail
      });
      setHumanReviewConfirmed(false);
      await loadPackages();
    } catch (err) {
      setErrorMsg(err?.message || 'No se pudo firmar el paquete.');
    } finally {
      setSigningId(null);
    }
  };

  return (
    <section className="mt-6 rounded-xl border border-slate-700/70 bg-slate-900/75 p-5 text-slate-100 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-base font-semibold tracking-tight text-white">
            Bandeja de Firma Técnica (Human-in-the-Loop)
          </h3>
          <p className="text-xs text-slate-400">
            Tenant: <span className="font-mono text-emerald-400">{tenantId}</span> · Paquetes en estado{' '}
            <span className="font-mono text-amber-300">PENDING_SIGN_OFF</span> · Verificación técnica de hash (no sustituye revisión jurídica)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="email"
            value={signerEmail}
            onChange={(e) => setSignerEmail(e.target.value)}
            placeholder="tecnico@organizacion.es"
            aria-label="Correo del técnico firmante"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar estado de paquetes"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="PENDING_SIGN_OFF">PENDING_SIGN_OFF</option>
            <option value="SIGNED">SIGNED</option>
            <option value="ALL">TODOS</option>
          </select>
          <button
            type="button"
            onClick={loadPackages}
            disabled={loading}
            className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            {loading ? 'Cargando...' : 'Refrescar'}
          </button>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2 text-xs text-slate-300">
        <input
          id="saare-hitl-confirm"
          type="checkbox"
          checked={humanReviewConfirmed}
          onChange={(e) => setHumanReviewConfirmed(e.target.checked)}
          className="h-4 w-4 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
        />
        <label htmlFor="saare-hitl-confirm" className="cursor-pointer select-none">
          Confirmo haber revisado el paquete y su hash previo antes de emitir la firma técnica.
        </label>
      </div>

      {errorMsg && (
        <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {lastReceipt && (
        <div className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-950/35 px-3 py-2.5 text-xs text-emerald-200">
          <div className="font-semibold">
            Paquete <span className="font-mono">{lastReceipt.id}</span> en estado{' '}
            <span className="font-mono">{lastReceipt.status}</span> ({lastReceipt.technicianEmail})
          </div>
          {lastReceipt.signedAt && (
            <div className="mt-0.5 font-mono text-[11px] text-emerald-300/90">
              signed_at: {lastReceipt.signedAt}
            </div>
          )}
          {lastReceipt.finalHash && (
            <div className="mt-1 break-all font-mono text-[11px] text-emerald-300">
              final_hash: {lastReceipt.finalHash}
            </div>
          )}
        </div>
      )}

      <div className="mt-4 overflow-x-auto">
        {packages.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            {loading ? 'Consultando paquetes en D1...' : 'No hay paquetes para el filtro seleccionado.'}
          </p>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-3">Paquete</th>
                <th className="py-2 pr-3">Evidencia</th>
                <th className="py-2 pr-3">Estado</th>
                <th className="py-2 pr-3">Pre-Sign / Final Hash</th>
                <th className="py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {packages.map((pkg) => {
                const isPending = pkg.status === 'PENDING_SIGN_OFF';
                const effectiveSignedAt =
                  pkg.signed_at || (lastReceipt?.id === pkg.id ? lastReceipt.signedAt : '');
                return (
                  <tr key={pkg.id} className="align-top">
                    <td className="py-3 pr-3 font-mono text-slate-200">
                      <div>{pkg.id}</div>
                      <div className="text-[11px] text-slate-500">{pkg.created_at || ''}</div>
                    </td>
                    <td className="py-3 pr-3 font-mono text-slate-300">
                      <div>{pkg.evidence_id || '-'}</div>
                      <div className="text-[11px] text-slate-500">
                        {pkg.technician_email
                          ? `Firmado: ${pkg.technician_email}`
                          : pkg.assignee_email
                            ? `Asignado: ${pkg.assignee_email}`
                            : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                          isPending
                            ? 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                            : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {pkg.status}
                      </span>
                    </td>
                    <td className="py-3 pr-3 font-mono text-[11px] text-slate-400">
                      <div className="max-w-xs truncate" title={pkg.pre_sign_hash}>
                        pre: {pkg.pre_sign_hash || '-'}
                      </div>
                      {pkg.final_hash && (
                        <div className="max-w-xs truncate text-emerald-300" title={pkg.final_hash}>
                          final: {pkg.final_hash}
                        </div>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      {isPending ? (
                        <button
                          type="button"
                          onClick={() => handleSign(pkg)}
                          disabled={signingId === pkg.id || !humanReviewConfirmed}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {signingId === pkg.id ? 'Firmando...' : 'Firmar paquete'}
                        </button>
                      ) : (
                        <span className="font-mono text-[11px] text-emerald-400">
                          {effectiveSignedAt ? new Date(effectiveSignedAt).toLocaleString() : 'Firmado'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}