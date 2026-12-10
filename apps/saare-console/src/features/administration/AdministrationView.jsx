import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import {
  sanitizeTenantCode,
  isValidTenantCode,
  saareFetch as defaultSaareFetch
} from '../../services/apiService';
import { API_ENDPOINTS } from '../../modules/registry';

const ADMIN_ROLES = new Set([
  'CISO_ADMIN',
  'SUPER_ADMIN',
  'ADMIN',
  'OWNER',
  'PLATFORM_ADMIN',
  'TENANT_ADMIN',
  'CISO_SECOPS_LEVEL_3',
  'SECURITY_OPERATOR'
]);

const SK_STORAGE_KEY = 'saare_tenant_sk_registry_v1';

function readSkRegistry() {
  try {
    const raw = localStorage.getItem(SK_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSkRegistry(registry) {
  try {
    localStorage.setItem(SK_STORAGE_KEY, JSON.stringify(registry));
  } catch {}
}

export default function AdministrationView({
  tenantId,
  userEmail,
  userRole = 'TENANT_ADMIN',
  licenseStatus = {},
  seats = [],
  seatsLimit = 5,
  saareFetch,
  onOpenAuthModal,
  onOpenSeatsModal,
  onRefreshSeats,
  onDownloadGpo,
  onOpenDeployHub
}) {
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [verifyingLicense, setVerifyingLicense] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState(null);

  const [seatAssigneeInput, setSeatAssigneeInput] = useState('');
  const [generatingSk, setGeneratingSk] = useState(false);
  const [skFeedback, setSkFeedback] = useState(null);
  const [copiedSkId, setCopiedSkId] = useState('');
  const [skRegistry, setSkRegistry] = useState(() => readSkRegistry());

  const [auditToken, setAuditToken] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);
  const [generatingToken, setGeneratingToken] = useState(false);
  const [tokenError, setTokenError] = useState('');

  const hasValidTenant = isValidTenantCode(tenantId || '');
  const normalizedTenant = hasValidTenant ? sanitizeTenantCode(tenantId) : 'SIN_TENANT';
  const isTenantAdmin = ADMIN_ROLES.has(String(userRole || '').toUpperCase());

  const tenantSkState = useMemo(() => {
    const entry = skRegistry[normalizedTenant];
    if (entry && typeof entry === 'object') {
      return {
        totalIssued: Number(entry.totalIssued || 0),
        activeKey: String(entry.activeKey || ''),
        keys: Array.isArray(entry.keys) ? entry.keys : []
      };
    }
    return { totalIssued: 0, activeKey: '', keys: [] };
  }, [skRegistry, normalizedTenant]);

  useEffect(() => {
    if (typeof onRefreshSeats === 'function' && hasValidTenant) {
      onRefreshSeats(normalizedTenant);
    }
  }, [hasValidTenant, normalizedTenant, onRefreshSeats]);

  const invokeApi = useCallback(
    async (endpoint, options = {}) => {
      const normalizedEndpoint = endpoint.startsWith('/api/v1')
        ? endpoint
        : `/api/v1${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

      const activeSk = tenantSkState.activeKey;
      const mergedHeaders = {
        ...(options.headers || {}),
        ...(activeSk
          ? {
              Authorization: `Bearer ${activeSk}`,
              'X-SAARE-API-Key': activeSk
            }
          : {})
      };

      const fetchFn = typeof saareFetch === 'function' ? saareFetch : defaultSaareFetch;
      const res = await fetchFn(normalizedEndpoint, {
        ...options,
        headers: mergedHeaders,
        overrideTenant: hasValidTenant ? normalizedTenant : '',
        overrideUser: userEmail,
        overrideRole: userRole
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
    [saareFetch, tenantSkState.activeKey, hasValidTenant, normalizedTenant, userEmail, userRole]
  );

  const syncKeyWithBrowserNode = useCallback(
    (apiKey, seatNumber, assigneeEmail) => {
      const msg = {
        source: 'SAARE_CONSOLE_WEB',
        type: 'SAARE_INJECT_L7_NODE_CONFIG',
        payload: {
          tenantId: normalizedTenant,
          apiKey,
          userEmail: assigneeEmail || userEmail || '',
          seatIndex: seatNumber,
          synced: true,
          syncedAt: new Date().toISOString()
        },
        tenantId: normalizedTenant,
        apiKey
      };
      try {
        window.postMessage(msg, window.location.origin);
      } catch {}
      try {
        window.dispatchEvent(new CustomEvent('saare:console:bridge', { detail: msg }));
      } catch {}
    },
    [normalizedTenant, userEmail]
  );

  const handleGenerateSkSaareCredential = useCallback(async () => {
    if (generatingSk) return;
    if (!hasValidTenant) {
      setSkFeedback({
        type: 'error',
        message: 'Selecciona un Tenant ID válido antes de generar una credencial sk_saare.'
      });
      return;
    }
    if (!isTenantAdmin) {
      setSkFeedback({
        type: 'error',
        message: 'Tu rol actual no tiene permisos de administración para emitir claves de asiento.'
      });
      return;
    }

    setGeneratingSk(true);
    setSkFeedback(null);

    const nextSeatCounter = tenantSkState.totalIssued + 1;
    const assignee = seatAssigneeInput.trim().toLowerCase() || userEmail || 'agente@tenant.local';
    const entropy = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toLowerCase();
    let issuedSk = `sk_saare_${normalizedTenant.toLowerCase()}_s${nextSeatCounter}_${entropy}`;
    let persistedOnServer = false;

    try {
      const serverResp = await invokeApi('/api/v1/auth/audit-token', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizedTenant,
          issuedBy: userEmail,
          assigneeEmail: assignee,
          role: userRole,
          seatIndex: nextSeatCounter,
          keyPrefix: 'sk_saare_',
          scope: 'AGENT_SEAT_RUNTIME_CREDENTIAL'
        })
      });
      const candidate = serverResp?.apiKey || serverResp?.key || serverResp?.token || serverResp?.data?.token;
      if (typeof candidate === 'string' && candidate.trim()) {
        issuedSk = candidate.trim();
        persistedOnServer = true;
      }
    } catch {}

    const newRecord = {
      id: `SEAT-KEY-${nextSeatCounter}-${Date.now()}`,
      seatNumber: nextSeatCounter,
      key: issuedSk,
      assignee,
      issuedBy: userEmail || 'admin',
      issuedAt: new Date().toISOString(),
      status: 'ACTIVE',
      serverSynced: persistedOnServer
    };

    const nextTenantState = {
      totalIssued: nextSeatCounter,
      activeKey: issuedSk,
      keys: [newRecord, ...tenantSkState.keys].slice(0, 50)
    };

    const updatedRegistry = {
      ...skRegistry,
      [normalizedTenant]: nextTenantState
    };
    setSkRegistry(updatedRegistry);
    writeSkRegistry(updatedRegistry);
    setSeatAssigneeInput('');
    syncKeyWithBrowserNode(issuedSk, nextSeatCounter, assignee);

    setSkFeedback({
      type: 'success',
      message: persistedOnServer
        ? `Credencial sk_saare generada y registrada en servidor (Asiento #${nextSeatCounter}).`
        : `Credencial sk_saare #${nextSeatCounter} emitida y vinculada en consola/nodo (pendiente de alta en backend si el endpoint requiere sesión previa).`
    });
    setGeneratingSk(false);
  }, [
    generatingSk,
    hasValidTenant,
    isTenantAdmin,
    tenantSkState,
    seatAssigneeInput,
    userEmail,
    normalizedTenant,
    invokeApi,
    userRole,
    skRegistry,
    syncKeyWithBrowserNode
  ]);

  const handleCopySkKey = useCallback(async (record) => {
    if (!record?.key || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(record.key);
      setCopiedSkId(record.id);
      setTimeout(() => setCopiedSkId(''), 2000);
    } catch {}
  }, []);

  const handleVerifyCredential = useCallback(
    async (e) => {
      e.preventDefault();
      const trimmedKey = licenseKeyInput.trim();
      if (!trimmedKey || verifyingLicense) return;

      if (!hasValidTenant) {
        setLicenseFeedback({
          type: 'error',
          message: 'Selecciona un Tenant ID válido antes de activar la licencia.'
        });
        return;
      }

      setVerifyingLicense(true);
      setLicenseFeedback(null);
      try {
        const res = await invokeApi('/api/v1/auth/verifylicense', {
          method: 'POST',
          body: JSON.stringify({
            tenantId: normalizedTenant,
            licenseKey: trimmedKey,
            email: userEmail
          })
        });
        if (res && res.ok === false) {
          throw new Error(res.error || res.message || 'No se pudo validar la clave de licencia.');
        }

        if (trimmedKey.startsWith('sk_saare_')) {
          const updatedRegistry = {
            ...skRegistry,
            [normalizedTenant]: {
              ...tenantSkState,
              activeKey: trimmedKey
            }
          };
          setSkRegistry(updatedRegistry);
          writeSkRegistry(updatedRegistry);
          syncKeyWithBrowserNode(trimmedKey, tenantSkState.totalIssued || 1, userEmail);
        }

        setLicenseFeedback({
          type: 'success',
          message: res?.message || 'Credencial verificada y vinculada al nodo L7.'
        });
        setLicenseKeyInput('');
      } catch (err) {
        setLicenseFeedback({
          type: 'error',
          message: err?.message || 'No se pudo validar la clave de licencia.'
        });
      } finally {
        setVerifyingLicense(false);
      }
    },
    [
      licenseKeyInput,
      verifyingLicense,
      hasValidTenant,
      invokeApi,
      normalizedTenant,
      userEmail,
      skRegistry,
      tenantSkState,
      syncKeyWithBrowserNode
    ]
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
      const res = await invokeApi('/api/v1/auth/audit-token', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizedTenant,
          scope: 'READ_ONLY_FORENSIC_AUDIT'
        })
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

  const isLicenseActive = Boolean(
    licenseStatus?.active ||
      licenseStatus?.valid ||
      String(licenseStatus?.status || '').toUpperCase() === 'ACTIVA' ||
      tenantSkState.activeKey
  );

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

        <div className="flex flex-wrap gap-2">
          {typeof onOpenDeployHub === 'function' && (
            <button
              type="button"
              onClick={onOpenDeployHub}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              Despliegue Nodo L7
            </button>
          )}
          {typeof onDownloadGpo === 'function' && (
            <button
              type="button"
              onClick={onDownloadGpo}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              Descargar GPO (.reg)
            </button>
          )}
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
      </div>

      {/* EMISIÓN DE CREDENCIALES SK_SAARE POR ASIENTO Y CONTABILIDAD DE BILLING */}
      <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/80 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-semibold text-white">
              Emisión de Credenciales de Asiento (sk_saare) &amp; Contabilidad del Tenant
            </h3>
            <p className="text-xs text-zinc-400">
              Genera claves de acceso para cada agente o nodo subordinado y contabiliza el total de
              asientos emitidos por el administrador del tenant.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Códigos sk_saare emitidos (Facturable)
              </div>
              <div className="font-mono text-base font-bold text-emerald-400">
                {tenantSkState.totalIssued}{' '}
                <span className="text-xs font-normal text-zinc-400">
                  / {seatsLimit} plazas máx.
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={seatAssigneeInput}
            onChange={(e) => setSeatAssigneeInput(e.target.value)}
            placeholder="Correo del operador o identificador del agente (opcional)"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500"
          />
          <button
            type="button"
            onClick={handleGenerateSkSaareCredential}
            disabled={generatingSk || !isTenantAdmin}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {generatingSk ? 'Emitiendo sk_saare...' : 'Generar Credencial sk_saare (+1 Asiento)'}
          </button>
        </div>

        {!isTenantAdmin && (
          <p className="text-xs text-amber-400">
            Solo los perfiles administradores del tenant pueden emitir nuevas credenciales sk_saare.
          </p>
        )}

        {skFeedback && (
          <div
            role="status"
            className={`rounded-lg border p-3 text-xs ${
              skFeedback.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                : 'border-red-500/40 bg-red-950/40 text-red-300'
            }`}
          >
            {skFeedback.message}
          </div>
        )}

        {tenantSkState.keys.length > 0 && (
          <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/80 p-3">
            <div className="flex items-center justify-between text-[11px] uppercase text-zinc-400">
              <span>Registro de claves emitidas en {normalizedTenant}</span>
              <span>Total histórico: {tenantSkState.totalIssued}</span>
            </div>
            <div className="max-h-52 space-y-2 overflow-y-auto">
              {tenantSkState.keys.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-2 rounded border border-zinc-800 bg-zinc-950 px-3 py-2 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <span className="font-bold text-zinc-200">Asiento #{item.seatNumber}</span>
                      <span>·</span>
                      <span className="truncate">{item.assignee}</span>
                      <span>·</span>
                      <span>{new Date(item.issuedAt).toLocaleString('es-ES')}</span>
                    </div>
                    <code className="block truncate font-mono text-xs text-emerald-300">
                      {item.key}
                    </code>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => syncKeyWithBrowserNode(item.key, item.seatNumber, item.assignee)}
                      className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800"
                    >
                      Inyectar en Nodo L7
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopySkKey(item)}
                      className="rounded border border-zinc-600 bg-zinc-800 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-700"
                    >
                      {copiedSkId === item.id ? 'Copiada' : 'Copiar sk_saare'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Estado de Licencia SAARE</h3>
            <StatusPill status={isLicenseActive ? 'ACTIVE' : 'PENDING'} />
          </div>

          <p className="text-xs text-zinc-400">
            Plan actual:{' '}
            <strong className="text-zinc-200">{licenseStatus?.plan || 'PRO_ENTERPRISE'}</strong>
          </p>

          <form onSubmit={handleVerifyCredential} className="space-y-3">
            <label htmlFor="saare-license-key" className="block text-xs font-medium text-zinc-300">
              Activar o vincular clave de licencia / sk_saare
            </label>
            <div className="flex gap-2">
              <input
                id="saare-license-key"
                type="text"
                value={licenseKeyInput}
                onChange={(e) => setLicenseKeyInput(e.target.value)}
                placeholder="sk_saare_... o SAARE-XXXX-XXXX"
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

        <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-white">Gestión de Plazas (Seats)</h3>
            <span className="font-mono text-xs text-zinc-300">
              {Math.max(seats.length, tenantSkState.totalIssued)} / {seatsLimit} asignadas
            </span>
          </div>

          <ProgressBar
            label="Ocupación de licencias y claves emitidas"
            value={Math.max(seats.length, tenantSkState.totalIssued)}
            max={seatsLimit}
          />

          <p className="text-xs text-zinc-400">
            Sincronizado con las plazas activas y el contador de credenciales emitidas del tenant.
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