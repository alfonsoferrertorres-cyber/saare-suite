import React, { useState, useEffect } from 'react';
import { StatusPill } from '../../components/SharedUI';
import { sanitizeTenantCode, isValidTenantCode } from '../../services/apiService';

const LEGAL_AGE_PROFILES = [
  {
    value: '13',
    label: '13 AÑOS',
    law: 'Estándar COPPA',
    activeClass: 'border-red-500 bg-red-600 text-white',
    idleClass: 'border-red-500/40 bg-red-950/30 text-red-200 hover:bg-red-900/40',
  },
  {
    value: '14',
    label: '14 AÑOS',
    law: 'LOPDGDD España',
    activeClass: 'border-amber-500 bg-amber-600 text-white',
    idleClass: 'border-amber-500/40 bg-amber-950/30 text-amber-200 hover:bg-amber-900/40',
  },
  {
    value: '16',
    label: '16 AÑOS',
    law: 'Estándar UE GDPR',
    activeClass: 'border-blue-500 bg-blue-600 text-white',
    idleClass: 'border-blue-500/40 bg-blue-950/30 text-blue-200 hover:bg-blue-900/40',
  },
  {
    value: '18',
    label: '18 AÑOS',
    law: 'Mayoría de edad',
    activeClass: 'border-emerald-500 bg-emerald-600 text-white',
    idleClass: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200 hover:bg-emerald-900/40',
  },
];

const VALID_AGES = new Set(['13', '14', '16', '18']);

export default function ParentalGovernanceTab({ tenantId, saareFetch }) {
  const [strictMinorMode, setStrictMinorMode] = useState(true);
  const [ageThreshold, setAgeThreshold] = useState('16');
  const [linkedAgentEmail, setLinkedAgentEmail] = useState('');
  const [linkedMinorTenantId, setLinkedMinorTenantId] = useState('');
  const [blockSelfHarmAndGrooming, setBlockSelfHarmAndGrooming] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [isError, setIsError] = useState(false);

  const cleanBaseTenant = isValidTenantCode(tenantId) ? sanitizeTenantCode(tenantId) : '';

  useEffect(() => {
    let active = true;
    async function loadCurrentPolicy() {
      if (typeof saareFetch !== 'function' || !cleanBaseTenant) return;
      try {
        const res = await saareFetch(
          `/api/v1/parental/policy?tenant=${encodeURIComponent(cleanBaseTenant)}`,
          {
            method: 'GET',
            overrideTenant: cleanBaseTenant
          }
        );
        if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
          return;
        }
        const data = res && typeof res.json === 'function' ? await res.json().catch(() => null) : res;
        if (!active || !data || typeof data !== 'object' || data.error) return;

        if (typeof data.strictMinorMode === 'boolean') {
          setStrictMinorMode(data.strictMinorMode);
        }
        if (data.ageThreshold !== undefined && data.ageThreshold !== null) {
          const parsedAge = String(data.ageThreshold);
          if (VALID_AGES.has(parsedAge)) {
            setAgeThreshold(parsedAge);
          }
        }
        if (typeof data.blockSelfHarmAndGrooming === 'boolean') {
          setBlockSelfHarmAndGrooming(data.blockSelfHarmAndGrooming);
        }
        if (data.linkedAgentEmail) {
          setLinkedAgentEmail(String(data.linkedAgentEmail));
        }
        if (data.linkedMinorTenantId && isValidTenantCode(data.linkedMinorTenantId)) {
          setLinkedMinorTenantId(sanitizeTenantCode(data.linkedMinorTenantId));
        }
      } catch {
        // Conserva valores por defecto si no hay conexión al backend
      }
    }
    loadCurrentPolicy();
    return () => {
      active = false;
    };
  }, [cleanBaseTenant, saareFetch]);

  const handleSaveSettings = async (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    setSaving(true);
    setStatusMessage('');
    setIsError(false);

    const rawLinked = String(linkedMinorTenantId || '').trim();
    if (rawLinked && !isValidTenantCode(rawLinked)) {
      setIsError(true);
      setStatusMessage('El Tenant vinculado no es válido (mínimo 2 caracteres, sin @).');
      setSaving(false);
      return;
    }

    const targetTenant = rawLinked
      ? sanitizeTenantCode(rawLinked)
      : cleanBaseTenant || String(tenantId || '').trim().toUpperCase();

    if (!targetTenant) {
      setIsError(true);
      setStatusMessage('Selecciona o configura un Tenant ID válido antes de guardar.');
      setSaving(false);
      return;
    }

    const cleanEmail = linkedAgentEmail.trim().toLowerCase();

    try {
      if (typeof saareFetch === 'function') {
        const res = await saareFetch('/api/v1/parental/policy', {
          method: 'POST',
          overrideTenant: targetTenant,
          body: JSON.stringify({
            parentTenantId: cleanBaseTenant || targetTenant,
            tenantId: targetTenant,
            linkedAgentEmail: cleanEmail,
            strictMinorMode,
            ageThreshold: Number(ageThreshold),
            blockSelfHarmAndGrooming,
          }),
        });

        if (res && typeof res === 'object' && 'ok' in res && !res.ok) {
          const errBody = typeof res.json === 'function' ? await res.json().catch(() => ({})) : {};
          throw new Error(errBody?.message || errBody?.error || `HTTP ${res.status || 400}`);
        }
      }

      setIsError(false);
      setStatusMessage(
        `Reglas de edad (${ageThreshold} años) aplicadas sobre ${targetTenant}${cleanEmail ? ` (${cleanEmail})` : ''}.`
      );
    } catch (err) {
      setIsError(true);
      setStatusMessage(err?.message || 'Error al guardar la configuración de protección.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSaveSettings}
      className="space-y-5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5"
      aria-label="Configuración de Gobernanza Parental y Protección de Menores"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
        <div>
          <h3 className="font-semibold text-white">Salvaguarda Determinista de Menores</h3>
          <p className="text-xs text-zinc-400">
            Interceptación local en Capa 7 antes de enviar prompts a modelos generativos externos.
          </p>
        </div>
        <StatusPill
          status={strictMinorMode ? 'ACTIVE' : 'WARNING'}
          label={strictMinorMode ? `PROTEGIDO · ${ageThreshold}+` : 'ESTÁNDAR'}
        />
      </div>

      <div>
        <span className="mb-2 block text-xs font-medium text-zinc-300">
          Selecciona perfil legal por edad (LOPDGDD / GDPR-K / COPPA)
        </span>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {LEGAL_AGE_PROFILES.map((tier) => {
            const isSelected = ageThreshold === tier.value;
            return (
              <button
                key={tier.value}
                type="button"
                onClick={() => setAgeThreshold(tier.value)}
                className={`rounded-lg border px-3 py-2.5 text-left transition cursor-pointer ${
                  isSelected ? tier.activeClass : tier.idleClass
                }`}
              >
                <span className="block text-xs font-extrabold">{tier.label}</span>
                <span className="block text-[11px] opacity-90">{tier.law}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="parental-agent-email" className="mb-1 block text-xs font-medium text-zinc-300">
            Correo del agente / menor vinculado
          </label>
          <input
            id="parental-agent-email"
            type="email"
            value={linkedAgentEmail}
            onChange={(e) => setLinkedAgentEmail(e.target.value)}
            placeholder="hijo16@dominio.com"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100"
          />
        </div>
        <div>
          <label htmlFor="parental-minor-tenant" className="mb-1 block text-xs font-medium text-zinc-300">
            Tenant vinculado (vacío = {cleanBaseTenant || tenantId || 'ACTIVO'})
          </label>
          <input
            id="parental-minor-tenant"
            type="text"
            value={linkedMinorTenantId}
            onChange={(e) => setLinkedMinorTenantId(e.target.value)}
            placeholder={cleanBaseTenant || tenantId || ''}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100"
          />
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3.5">
          <input
            id="parental-strict-mode"
            type="checkbox"
            checked={strictMinorMode}
            onChange={(e) => setStrictMinorMode(e.target.checked)}
            className="mt-1 h-4 w-4 accent-red-600"
          />
          <label htmlFor="parental-strict-mode" className="text-xs text-zinc-200">
            <span className="block font-semibold text-white">
              Modo Estricto de Entorno Educativo / Familiar
            </span>
            Bloquea generación NSFW, violencia explícita y manipulación emocional en tiempo real.
          </label>
        </div>

        <div className="flex items-start gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-3.5">
          <input
            id="parental-safety-filter"
            type="checkbox"
            checked={blockSelfHarmAndGrooming}
            onChange={(e) => setBlockSelfHarmAndGrooming(e.target.checked)}
            className="mt-1 h-4 w-4 accent-red-600"
          />
          <label htmlFor="parental-safety-filter" className="text-xs text-zinc-200">
            <span className="block font-semibold text-white">Escudo Anti-Autolesión y Grooming</span>
            Cortafuegos determinista inmediato con registro de auditoría local sin fuga de datos.
          </label>
        </div>
      </div>

      {statusMessage && (
        <div
          role={isError ? 'alert' : 'status'}
          className={`rounded-lg border p-3 text-xs ${
            isError
              ? 'border-red-500/40 bg-red-950/40 text-red-300'
              : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
          }`}
        >
          {statusMessage}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50 cursor-pointer"
        >
          {saving ? 'Guardando...' : 'Aplicar salvaguardas'}
        </button>
      </div>
    </form>
  );
}