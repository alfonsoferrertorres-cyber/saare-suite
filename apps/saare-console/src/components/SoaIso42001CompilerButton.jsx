// saare-console/src/components/SoaIso42001CompilerButton.jsx
import React, { useState, useEffect, useCallback } from 'react';
import { SAARE_CONFIG } from '../config/saareState';
import { sanitizeTenantCode, isValidTenantCode } from '../services/api/apiService';

const LOGGED_OUT_FLAG_KEY = 'saare_explicit_logout';

const resolveApiBase = () => {
  const envUrl =
    typeof import.meta !== 'undefined'
      ? import.meta.env?.VITE_CONTROL_PLANE_URL || import.meta.env?.VITE_API_URL
      : '';
  const raw = String(
    SAARE_CONFIG?.CONTROL_PLANE_URL ||
      envUrl ||
      SAARE_CONFIG?.API_BASE_URL ||
      'https://api.saare.es'
  )
    .trim()
    .replace(/\/+$/, '');
  return raw
    .replace(/\/api\/v1$/i, '')
    .replace(/\/api$/i, '')
    .replace(/\/v1$/i, '');
};

const isExplicitlyLoggedOut = () => {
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

const readStoredToken = () => {
  if (typeof window === 'undefined' || isExplicitlyLoggedOut()) return '';
  try {
    return (
      window.sessionStorage?.getItem('saare_token') ||
      window.sessionStorage?.getItem('saare_auth_token') ||
      window.localStorage?.getItem('saare_token') ||
      window.localStorage?.getItem('saare_auth_token') ||
      ''
    );
  } catch {
    return '';
  }
};

export default function SoaIso42001CompilerButton({
  tenantId = '',
  authToken = '',
  onCompiled
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [soaData, setSoaData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [scopeInput, setScopeInput] = useState('Sistema de IA Corporativo y Agentes L7');
  const [exclusionsInput, setExclusionsInput] = useState(
    'Sistemas de propÃ³sito general sin despliegue en producciÃ³n bajo este tenant'
  );
  const [ownerInput, setOwnerInput] = useState('Responsable de Gobernanza IA / CISO');

  const cleanTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';
  const effectiveToken = String(authToken || readStoredToken() || '')
    .replace(/^Bearer\s+/i, '')
    .trim();

  useEffect(() => {
    setSoaData(null);
    setErrorMsg('');
  }, [cleanTenant]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const buildHeaders = useCallback(() => {
    const headers = { 'Content-Type': 'application/json' };
    if (cleanTenant) headers['x-saare-tenant'] = cleanTenant;
    if (effectiveToken) headers.Authorization = `Bearer ${effectiveToken}`;
    return headers;
  }, [cleanTenant, effectiveToken]);

  const fetchCurrentSoa = useCallback(async () => {
    if (!cleanTenant) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const query = `?tenant=${encodeURIComponent(cleanTenant)}`;
      const res = await fetch(`${resolveApiBase()}/api/v1/soa/iso42001${query}`, {
        method: 'GET',
        headers: buildHeaders()
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404) {
          setSoaData(null);
          return;
        }
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }
      if (data?.soa) {
        setSoaData(data.soa);
        if (data.soa.scope) setScopeInput(String(data.soa.scope));
        if (data.soa.exclusions) setExclusionsInput(String(data.soa.exclusions));
        if (data.soa.statementOwner) setOwnerInput(String(data.soa.statementOwner));
      }
    } catch (err) {
      setErrorMsg(String(err?.message || 'No se pudo consultar el estado del SoA ISO/IEC 42001.'));
    } finally {
      setLoading(false);
    }
  }, [cleanTenant, buildHeaders]);

  useEffect(() => {
    if (open && cleanTenant) {
      fetchCurrentSoa();
    }
  }, [open, cleanTenant, fetchCurrentSoa]);

  const handleCompileSoa = async (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!cleanTenant) {
      setErrorMsg('Configura un Tenant ID vÃ¡lido antes de compilar la DeclaraciÃ³n de Aplicabilidad.');
      return;
    }
    if (!effectiveToken) {
      setErrorMsg('Inicia sesiÃ³n o introduce un Token Bearer para compilar el SoA en el backend.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${resolveApiBase()}/api/v1/soa/iso42001/compile`, {
        method: 'POST',
        headers: buildHeaders(),
        body: JSON.stringify({
          tenantId: cleanTenant,
          tenant: cleanTenant,
          standard: 'ISO_IEC_42001_2023',
          scope: scopeInput.trim() || 'Sistema de IA Corporativo y Agentes L7',
          exclusions: exclusionsInput.trim() || 'Ninguna declarada',
          statementOwner: ownerInput.trim() || 'Responsable de Gobernanza IA / CISO'
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
      }

      const compiledSoa = data?.soa || data;
      setSoaData(compiledSoa);

      const hash = String(
        compiledSoa?.compiledHash ||
          compiledSoa?.hash ||
          data?.compiledHash ||
          data?.hash ||
          ''
      ).trim();

      if (hash && typeof onCompiled === 'function') {
        onCompiled(hash);
      }
    } catch (err) {
      setErrorMsg(String(err?.message || 'Error al compilar el SoA ISO/IEC 42001.'));
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadJson = () => {
    if (!soaData || typeof window === 'undefined' || typeof document === 'undefined') return;
    const blob = new Blob([JSON.stringify(soaData, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `soa-iso42001-${(cleanTenant || 'tenant').toLowerCase()}-${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErrorMsg('');
          setOpen(true);
        }}
        title="Compilar o consultar Statement of Applicability (SoA) ISO/IEC 42001"
        className="no-print fixed bottom-4 right-4 z-40 rounded-lg border border-[#1A1D20] bg-[#4A5258] px-3.5 py-2 text-[11px] font-mono font-bold uppercase tracking-wider text-[#F6F6F5] shadow-lg transition hover:bg-[#1A1D20] cursor-pointer"
      >
        SoA ISO 42001
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Compilador SoA ISO/IEC 42001"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-[#B5B7B9] bg-[#F6F6F5] p-5 text-[#1A1D20] shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#C8CCD1] pb-3">
              <div>
                <h2 className="text-sm font-black uppercase tracking-wider text-[#1A1D20]">
                  Statement of Applicability Â· ISO/IEC 42001
                </h2>
                <p className="text-[11px] font-mono text-[#4A5258]">
                  Tenant: <strong>{cleanTenant || 'SIN ASIGNAR'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded border border-[#B5B7B9] bg-[#E4E2DC] px-2.5 py-1 text-xs font-bold text-[#1A1D20] hover:bg-[#D8DADF] cursor-pointer"
              >
                Cerrar
              </button>
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-red-400 bg-red-50 p-3 text-xs font-medium text-red-800">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCompileSoa} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-mono font-bold uppercase text-[11px] text-[#4A5258]">
                  Alcance del AIMS / Sistema de IA
                </label>
                <input
                  type="text"
                  value={scopeInput}
                  onChange={(e) => setScopeInput(e.target.value)}
                  className="w-full rounded-lg border border-[#B5B7B9] bg-white px-3 py-2 text-xs text-[#1A1D20] focus:border-[#4A5258] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono font-bold uppercase text-[11px] text-[#4A5258]">
                  Exclusiones Justificadas
                </label>
                <input
                  type="text"
                  value={exclusionsInput}
                  onChange={(e) => setExclusionsInput(e.target.value)}
                  className="w-full rounded-lg border border-[#B5B7B9] bg-white px-3 py-2 text-xs text-[#1A1D20] focus:border-[#4A5258] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono font-bold uppercase text-[11px] text-[#4A5258]">
                  Responsable de la DeclaraciÃ³n
                </label>
                <input
                  type="text"
                  value={ownerInput}
                  onChange={(e) => setOwnerInput(e.target.value)}
                  className="w-full rounded-lg border border-[#B5B7B9] bg-white px-3 py-2 text-xs text-[#1A1D20] focus:border-[#4A5258] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                {soaData && (
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="rounded-lg border border-[#B5B7B9] bg-[#E4E2DC] px-3 py-2 text-xs font-bold uppercase text-[#1A1D20] hover:bg-[#D8DADF] cursor-pointer"
                  >
                    Exportar JSON
                  </button>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg bg-[#4A5258] px-4 py-2 text-xs font-bold uppercase text-[#F6F6F5] hover:bg-[#1A1D20] disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Compilando...' : 'Compilar SoA ISO 42001'}
                </button>
              </div>
            </form>

            {soaData && (
              <div className="rounded-lg border border-[#C8CCD1] bg-[#E4E2DC] p-3 text-xs space-y-2">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="font-bold uppercase text-[#1A1D20]">Ãšltima compilaciÃ³n</span>
                  <span className="text-[#4A5258]">
                    {String(soaData.compiledAt || soaData.updatedAt || new Date().toISOString())}
                  </span>
                </div>
                {(soaData.compiledHash || soaData.hash) && (
                  <div className="break-all font-mono text-[11px] text-[#1A1D20]">
                    Hash: <strong>{String(soaData.compiledHash || soaData.hash)}</strong>
                  </div>
                )}
                <pre className="max-h-48 overflow-auto rounded border border-[#B5B7B9] bg-white p-2.5 font-mono text-[11px] text-[#1A1D20]">
                  {JSON.stringify(soaData, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}