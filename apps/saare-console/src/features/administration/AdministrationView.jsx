import React, { useState, useEffect, useCallback } from 'react';
import { StatusPill, ProgressBar } from '../../components/SharedUI';

export default function AdministrationView({
  tenantId,
  userEmail,
  licenseStatus = {},
  seats = [],
  seatsLimit = 5,
  saareFetch,
  onOpenAuthModal,
  onOpenSeatsModal,
  onRefreshSeats,
}) {
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [verifyingLicense, setVerifyingLicense] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState(null);

  const [auditToken, setAuditToken] = useState('');
  const [generatingToken, setGeneratingToken] = useState(false);
  const [tokenError, setTokenError] = useState('');

  const normalizedTenant = String(tenantId || 'DEFAULT').toUpperCase();

  // Sincroniza asientos desde backend D1 al montar o cambiar de tenant
  useEffect(() => {
    if (typeof onRefreshSeats === 'function') {
      onRefreshSeats(normalizedTenant);
    }
  }, [normalizedTenant, onRefreshSeats]);

  const handleVerifyCredential = useCallback(
    async (e) => {
      e.preventDefault();
      const trimmedKey = licenseKeyInput.trim();
      if (!trimmedKey || typeof saareFetch !== 'function') return;

      setVerifyingLicense(true);
      setLicenseFeedback(null);
      try {
        // Endpoint estandarizado bajo /api/v1/
        const res = await saareFetch('/api/v1/auth/verifylicense', {
          method: 'POST',
          body: JSON.stringify({
            tenantId: normalizedTenant,
            licenseKey: trimmedKey,
            email: userEmail,
          }),
        });
        setLicenseFeedback({
          type: 'success',
          message: res?.message || 'Licencia verificada y vinculada al nodo L7.',
        });
        setLicenseKeyInput('');
      } catch (err) {
        setLicenseFeedback({
          type: 'error',
          message: err?.message || 'No se pudo validar la clave de licencia.',
        });
      } finally {
        setVerifyingLicense(false);
      }
    },
    [licenseKeyInput, saareFetch, normalizedTenant, userEmail]
  );

  const handleGenerateAuditToken = useCallback(async () => {
    if (typeof saareFetch !== 'function') return;
    setGeneratingToken(true);
    setTokenError('');
    try {
      // Endpoint estandarizado bajo /api/v1/
      const res = await saareFetch('/api/v1/auth/audit-token', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizedTenant,
          scope: 'READ_ONLY_FORENSIC_AUDIT',
        }),
      });
      setAuditToken(res?.token || '');
    } catch (err) {
      setTokenError(err?.message || 'Error al emitir token de auditorÃƒÂ­a externa.');
    } finally {
      setGeneratingToken(false);
    }
  }, [saareFetch, normalizedTenant]);

  const handleOpenSeatsManager = () => {
    if (typeof onOpenSeatsModal === 'function') {
      onOpenSeatsModal(normalizedTenant);
    }
  };

  return (
    <section className="space-y-6" aria-label="AdministraciÃƒÂ³n del Tenant y Licencias">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-white">AdministraciÃƒÂ³n & SoberanÃƒÂ­a del Tenant</h2>
          <p className="text-sm text-zinc-400">
            OrganizaciÃƒÂ³n: <span className="font-mono text-zinc-200">{normalizedTenant}</span> Ã‚Â·
            Operador: <span className="text-zinc-200">{userEmail || 'SesiÃƒÂ³n local'}</span>
          </p>
        </div>

        {typeof onOpenAuthModal === 'function' && (
          <button
            type="button"
            onClick={() => onOpenAuthModal('LOGIN')}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Cambiar credenciales / SesiÃƒÂ³n
          </button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Bloque de Licencia */}
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Estado de Licencia SAARE</h3>
            <StatusPill status={licenseStatus?.active ? 'ACTIVE' : 'PENDING'} />
          </div>

          <p className="text-xs text-zinc-400">
            Plan actual: <strong className="text-zinc-200">{licenseStatus?.plan || 'PRO_ENTERPRISE'}</strong>
          </p>

          <form onSubmit={handleVerifyCredential} className="space-y-3">
            <label htmlFor="saare-license-key" className="block text-xs font-medium text-zinc-300">
              Activar o renovar clave de licencia
            </label>
            <div className="flex gap-2">
              <input
                id="saare-license-key"
                type="text"
                value={licenseKeyInput}
                onChange={(e) => setLicenseKeyInput(e.target.value)}
                placeholder="SAARE-XXXX-XXXX-XXXX"
                className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-xs text-white placeholder-zinc-500"
              />
              <button
                type="submit"
                disabled={verifyingLicense || !licenseKeyInput.trim()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
              >
                {verifyingLicense ? 'Validando...' : 'Activar'}
              </button>
            </div>
          </form>

          {licenseFeedback && (
            <div
              role="status"
              className={`rounded-lg border p-3 text-xs ${
                licenseFeedback.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : 'border-red-500/40 bg-red-950/40 text-red-300'
              }`}
            >
              {licenseFeedback.message}
            </div>
          )}
        </div>

        {/* Bloque de Plazas (Fuente ÃƒÂºnica: backend D1 vÃƒÂ­a props) */}
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">GestiÃƒÂ³n de Plazas (Seats)</h3>
            <span className="font-mono text-xs text-zinc-300">
              {seats.length} / {seatsLimit} asignadas
            </span>
          </div>

          <ProgressBar
            label="OcupaciÃƒÂ³n de licencias"
            value={seats.length}
            max={seatsLimit}
          />

          <p className="text-xs text-zinc-400">
            Sincronizado directamente con la base de datos D1 del plano de control.
          </p>

          <button
            type="button"
            onClick={handleOpenSeatsManager}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-800"
          >
            Administrar usuarios y plazas
          </button>
        </div>

        {/* Token de AuditorÃƒÂ­a Externa */}
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5 lg:col-span-2">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-semibold text-white">Token de AuditorÃƒÂ­a Forense (Solo Lectura)</h3>
              <p className="text-xs text-zinc-400">
                Genera un token temporal firmado para auditores externos o certificadores ISO 42001.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGenerateAuditToken}
              disabled={generatingToken}
              className="rounded-lg bg-zinc-800 px-4 py-2 text-xs font-semibold text-white hover:bg-red-600 disabled:opacity-50"
            >
              {generatingToken ? 'Generando...' : 'Emitir Token de AuditorÃƒÂ­a'}
            </button>
          </div>

          {tokenError && (
            <div role="alert" className="rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-300">
              {tokenError}
            </div>
          )}

          {auditToken && (
            <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-3">
              <div className="mb-1 text-[11px] uppercase text-zinc-400">Token generado (cÃƒÂ³pialo ahora):</div>
              <code className="block break-all font-mono text-xs text-emerald-300">{auditToken}</code>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}