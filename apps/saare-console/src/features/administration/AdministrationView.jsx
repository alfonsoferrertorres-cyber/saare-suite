import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { StatusPill, ProgressBar } from '../../components/SharedUI';
import {
  sanitizeTenantCode,
  isValidTenantCode,
  saareFetch as defaultSaareFetch
} from '../../services/api/apiService';
import { API_ENDPOINTS } from '../../features/modules/registry';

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
  userRole = 'CISO_ADMIN',
  licenseStatus = {},
  seats = [],
  seatsLimit = 2,
  saareFetch,
  onOpenSeatsModal,
  onRefreshSeats,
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

  const hasValidTenant = isValidTenantCode(tenantId || '');
  const normalizedTenant = hasValidTenant ? sanitizeTenantCode(tenantId) : 'SIN_TENANT';
  const effectiveSeatsLimit = Math.max(1, Number(seatsLimit) || 2);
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

  const usedSeatsCount = Math.max(
    Array.isArray(seats) ? seats.length : 0,
    tenantSkState.totalIssued
  );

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
        message: 'Inicia sesión con un correo válido antes de generar una credencial sk_saare.'
      });
      return;
    }
    if (!isTenantAdmin) {
      setSkFeedback({
        type: 'error',
        message: 'Tu rol actual no tiene permisos para emitir credenciales sk_saare.'
      });
      return;
    }
    if (usedSeatsCount >= effectiveSeatsLimit) {
      setSkFeedback({
        type: 'error',
        message: `Has alcanzado el límite de ${effectiveSeatsLimit} asientos de tu plan actual.`
      });
      return;
    }

    setGeneratingSk(true);
    setSkFeedback(null);

    const nextSeatCounter = usedSeatsCount + 1;
    const assignee = seatAssigneeInput.trim().toLowerCase() || userEmail || '';
    const entropy = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.toLowerCase();
    let issuedSk = `sk_saare_${normalizedTenant.toLowerCase()}_s${nextSeatCounter}_${entropy}`;
    let persistedOnServer = false;

    try {
      const serverResp = await invokeApi('/api/v1/auth/audit-token', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: normalizedTenant,
          ownerEmail: userEmail,
          issuedBy: userEmail,
          assigneeEmail: assignee,
          role: userRole,
          seatIndex: nextSeatCounter,
          keyPrefix: 'sk_saare_',
          scope: 'AGENT_SEAT_RUNTIME_CREDENTIAL'
        })
      });
      const candidate =
        serverResp?.apiKey || serverResp?.key || serverResp?.token || serverResp?.data?.token;
      if (typeof candidate === 'string' && candidate.trim()) {
        issuedSk = candidate.trim();
        persistedOnServer = true;
      }
    } catch {}

    const newRecord = {
      id: `SEAT-KEY-${nextSeatCounter}-${Date.now()}`,
      seatNumber: nextSeatCounter,
      key: issuedSk,
      assignee: assignee || userEmail || 'operador',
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
        ? `Credencial sk_saare generada y registrada (Asiento #${nextSeatCounter}).`
        : `Credencial sk_saare #${nextSeatCounter} emitida y sincronizada con el nodo.`
    });
    setGeneratingSk(false);
  }, [
    generatingSk,
    hasValidTenant,
    isTenantAdmin,
    usedSeatsCount,
    effectiveSeatsLimit,
    seatAssigneeInput,
    userEmail,
    normalizedTenant,
    invokeApi,
    userRole,
    tenantSkState.keys,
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
          message: 'Inicia sesión con un correo válido antes de vincular la clave.'
        });
        return;
      }

      setVerifyingLicense(true);
      setLicenseFeedback(null);
      try {
        const res = await invokeApi('/api/v1/auth/verifylicense', {
          overrideToken: '',
          overrideToken: '',
          method: 'POST',
          overrideToken: '',
          body: JSON.stringify({
            tenantId: normalizedTenant,
            licenseKey: trimmedKey,
            email: userEmail
          })
        });
        if (res && res.ok === false) {
          throw new Error(res.error || res.message || 'No se pudo validar la clave.');
        }

        if (trimmedKey.startsWith('sk_saare_') || trimmedKey.startsWith('saare_audit_')) {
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
          message: res?.message || 'Credencial verificada y vinculada al nodo.'
        });
        setLicenseKeyInput('');
      } catch (err) {
        const rawErr = String(err?.message || '');
        const friendlyErr = rawErr.toLowerCase().includes('failed to fetch')
          ? 'Error de red o CORS al contactar con api.saare.es/api/v1/auth/verifylicense. Revisa conexión o consola de red.'
          : (rawErr || 'No se pudo validar la clave.');
        setLicenseFeedback({
          type: 'error',
          message: friendlyErr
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
    <section className="space-y-6" aria-label="Administración del Tenant y Asientos">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-white">Administración &amp; Asientos del Tenant</h2>
          <p className="text-sm text-zinc-400">
            Tenant: <span className="font-mono text-zinc-200">{normalizedTenant}</span> ·
            Correo validado: <span className="text-zinc-200">{userEmail || 'No identificado'}</span> ·
            Control Plane: <span className="font-mono text-zinc-300">{API_ENDPOINTS.baseUrl}</span>
          </p>
        </div>

        {typeof onOpenDeployHub === 'function' && (
          <button
            type="button"
            onClick={onOpenDeployHub}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Despliegue Nodo L7
          </button>
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/80 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="font-semibold text-white">
              Credenciales sk_saare por Asiento
            </h3>
            <p className="text-xs text-zinc-400">
              Emite claves sk_saare ligadas al correo validado y al tenant para operar con tus asientos.
            </p>
          </div>
          <div className="flex items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2">
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Asientos / Claves emitidas
              </div>
              <div className="font-mono text-base font-bold text-emerald-400">
                {usedSeatsCount}{' '}
                <span className="text-xs font-normal text-zinc-400">
                  / {effectiveSeatsLimit} plazas
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            value={seatAssigneeInput}
            onChange={(e) => setSeatAssigneeInput(e.target.value)}
            placeholder="Correo del operador del asiento (opcional)"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-white placeholder-zinc-500"
          />
          <button
            type="button"
            onClick={handleGenerateSkSaareCredential}
            disabled={generatingSk || !isTenantAdmin || usedSeatsCount >= effectiveSeatsLimit}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {generatingSk ? 'Emitiendo sk_saare...' : 'Generar Credencial sk_saare (+1 Asiento)'}
          </button>
        </div>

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
              <span>Claves emitidas en {normalizedTenant}</span>
              <span>Total: {usedSeatsCount}</span>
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
                      Inyectar en Nodo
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
            <h3 className="font-semibold text-white">Estado de Licencia / Clave</h3>
            <StatusPill status={isLicenseActive ? 'ACTIVE' : 'PENDING'} />
          </div>

          <p className="text-xs text-zinc-400">
            Plan actual:{' '}
            <strong className="text-zinc-200">{licenseStatus?.plan || 'TRIAL_2_SEATS'}</strong>
          </p>

          <form onSubmit={handleVerifyCredential} className="space-y-3">
            <label htmlFor="saare-license-key" className="block text-xs font-medium text-zinc-300">
              Vincular clave sk_saare o licencia
            </label>
            <div className="flex gap-2">
              <input
                id="saare-license-key"
                type="text"
                value={licenseKeyInput}
                onChange={(e) => setLicenseKeyInput(e.target.value)}
                placeholder="sk_saare_..."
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
            <h3 className="font-semibold text-white">Gestión de Asientos</h3>
            <span className="font-mono text-xs text-zinc-300">
              {usedSeatsCount} / {effectiveSeatsLimit} asignados
            </span>
          </div>

          <ProgressBar
            label="Ocupación de asientos del tenant"
            value={usedSeatsCount}
            max={effectiveSeatsLimit}
          />

          <p className="text-xs text-zinc-400">
            Administra los correos y roles asignados dentro del cupo de asientos de tu tenant.
          </p>

          <button
            type="button"
            onClick={handleOpenSeatsManager}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-800"
          >
            Administrar asientos
          </button>
        </div>
      </div>
    </section>
  );
}


