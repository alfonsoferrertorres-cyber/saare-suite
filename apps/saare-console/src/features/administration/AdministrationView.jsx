import React, { useState, useEffect, useCallback } from 'react';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import {
  apiService,
  sanitizeTenantCode,
  isValidTenantCode,
  saareFetch as defaultSaareFetch
} from '../../services/apiService';
import { API_ENDPOINTS } from '../../modules/registry';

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
  const [copiedToken, setCopiedToken] = useState(false);
  const [generatingToken, setGeneratingToken] = useState(false);
  const [tokenError, setTokenError] = useState('');

  const hasValidTenant = isValidTenantCode(tenantId || '');
  const normalizedTenant = hasValidTenant ? sanitizeTenantCode(tenantId) : 'SIN_TENANT';

  useEffect(() => {
    if (typeof onRefreshSeats === 'function' && hasValidTenant) {
      onRefreshSeats(normalizedTenant);
    }
  }, [hasValidTenant, normalizedTenant, onRefreshSeats]);

  const invokeApi = useCallback(
    async (endpoint, options = {}) => {
      if (typeof saareFetch === 'function') {
        return saareFetch(endpoint, options);
      }
      const res = await defaultSaareFetch(endpoint, {
        ...options,
        overrideTenant: hasValidTenant ? normalizedTenant : '',
      });
      if (res && typeof res.json === 'function') {
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(payload?.message || payload?.error || `HTTP ${res.status}`);
        }
        return payload;
      }
      if (res && res.ok === false) {
        throw new Error(res.error || res.message || `HTTP ${res.status || 500}`);
      }
      return res;
    },
    [saareFetch, hasValidTenant, normalizedTenant]
  );

  const handleVerifyCredential = useCallback(
    async (e) => {
      e.preventDefault();
      const trimmedKey = licenseKeyInput.trim();
      if (!trimmedKey || verifyingLicense) return;

      if (!hasValidTenant) {
        setLicenseFeedback({
          type: 'error',
          message: 'Selecciona un Tenant ID válido antes de activar la licencia.',
        });
        return;
      }

      setVerifyingLicense(true);
      setLicenseFeedback(null);
      try {
        const res = await invokeApi('/auth/verifylicense', {
          method: 'POST',
          body: JSON.stringify({
            tenantId: normalizedTenant,
            licenseKey: trimmedKey,
            email: userEmail,
          }),
        });
        if (res && res.ok === false) {
          throw new Error(res.error || res.message || 'No se pudo validar la clave de licencia.');
        }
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
    [licenseKeyInput, verifyingLicense, hasValidTenant, invokeApi, normalizedTenant, userEmail]
  );

  const handleGenerateAuditToken = useCallback(async () => {
    if (generatingToken) return;
    if (!hasValidTenant) {
      setTokenError('Selecciona un Tenant ID válido antes de emitir un token de auditoría.');
      return;
    }

    setGeneratingToken(true);
    setTokenError('');
    setCopiedToken(false);
    try {
      const res = await invokeApi('/auth/audit-token', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizedTenant,
          scope: 'READ_ONLY_FORENSIC_AUDIT',
        }),
      });
      if (res && res.ok === false) {
        throw new Error(res.error || res.message || 'Error al emitir token de auditoría externa.');
      }
      const issued = res?.token || res?.data?.token || '';
      if (!issued) {
        throw new Error('El plano de control no devolvió un token de auditoría.');
      }
      setAuditToken(issued);
    } catch (err) {
      setTokenError(err?.message || 'Error al emitir token de auditoría externa.');
    } finally {
      setGeneratingToken(false);
    }
  }, [generatingToken, hasValidTenant, invokeApi, normalizedTenant]);

  const handleCopyToken = useCallback(async () => {
    if (!auditToken || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(auditToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setCopiedToken(false);
    }
  }, [auditToken]);

  const handleOpenSeatsManager = () => {
    if (typeof onOpenSeatsModal === 'function') {
      onOpenSeatsModal(hasValidTenant ? normalizedTenant : '');
    }
  };

  return (
    <section className="space-y-6" aria-label="Administración del Tenant y Licencias">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-white">Administración &amp; Soberanía del Tenant</h2>
          <p className="text-sm text-zinc-400">
            Organización: <span className="font-mono text-zinc-200">{normalizedTenant}</span> ·
            Operador: <span className="text-zinc-200">{userEmail || 'Sesión local'}</span> ·
            Control Plane: <span className="font-mono text-zinc-300">{API_ENDPOINTS.baseUrl}</span>
          </p>
        </div>

        {typeof onOpenAuthModal === 'function' && (
          <button
            type="button"
            onClick={() => onOpenAuthModal('LOGIN')}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Cambiar credenciales / Sesión
          </button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Estado de Licencia SAARE</h3>
            <StatusPill status={licenseStatus?.active ? 'ACTIVE' : 'PENDING'} />
          </div>

          <p className="text-xs text-zinc-400">
            Plan actual:{' '}
            <strong className="text-zinc-200">{licenseStatus?.plan || 'PRO_ENTERPRISE'}</strong>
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
                disabled={
                  verifyingLicense ||
                  !licenseKeyInput.trim() ||
                  typeof apiService?.verifyToken !== 'function'
                }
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

        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Gestión de Plazas (Seats)</h3>
            <span className="font-mono text-xs text-zinc-300">
              {seats.length} / {seatsLimit} asignadas
            </span>
          </div>

          <ProgressBar label="Ocupación de licencias" value={seats.length} max={seatsLimit} />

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

        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5 lg:col-span-2">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-semibold text-white">Token de Auditoría Forense (Solo Lectura)</h3>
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
              {generatingToken ? 'Generando...' : 'Emitir Token de Auditoría'}
            </button>
          </div>

          {tokenError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-300"
            >
              {tokenError}
            </div>
          )}

          {auditToken && (
            <div className="space-y-2 rounded-lg border border-zinc-700 bg-zinc-900 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] uppercase text-zinc-400">
                  Token generado (cópialo ahora):
                </span>
                <button
                  type="button"
                  onClick={handleCopyToken}
                  className="rounded border border-zinc-600 bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-700"
                >
                  {copiedToken ? 'Copiado' : 'Copiar token'}
                </button>
              </div>
              <code className="block break-all font-mono text-xs text-emerald-300">
                {auditToken}
              </code>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}