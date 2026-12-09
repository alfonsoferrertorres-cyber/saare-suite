import React, { useState, useEffect } from 'react';
import { StatusPill } from '../../components/SharedUI';

export default function ParentalGovernanceTab({ tenantId, saareFetch }) {
  const [strictMinorMode, setStrictMinorMode] = useState(true);
  const [ageThreshold, setAgeThreshold] = useState('16');
  const [blockSelfHarmAndGrooming, setBlockSelfHarmAndGrooming] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    let active = true;
    async function loadCurrentPolicy() {
      if (typeof saareFetch !== 'function' || !tenantId) return;
      try {
        const res = await saareFetch(
          `/api/v1/parental/policy?tenant=${encodeURIComponent(tenantId)}`
        );
        if (!active || !res) return;
        if (typeof res.strictMinorMode === 'boolean') {
          setStrictMinorMode(res.strictMinorMode);
        }
        if (res.ageThreshold !== undefined && res.ageThreshold !== null) {
          setAgeThreshold(String(res.ageThreshold));
        }
        if (typeof res.blockSelfHarmAndGrooming === 'boolean') {
          setBlockSelfHarmAndGrooming(res.blockSelfHarmAndGrooming);
        }
      } catch {
        // Conserva valores por defecto si no hay conexión al backend
      }
    }
    loadCurrentPolicy();
    return () => {
      active = false;
    };
  }, [tenantId, saareFetch]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage('');

    try {
      if (typeof saareFetch === 'function') {
        await saareFetch('/api/v1/parental/policy', {
          method: 'POST',
          body: JSON.stringify({
            tenantId,
            strictMinorMode,
            ageThreshold: Number(ageThreshold),
            blockSelfHarmAndGrooming,
          }),
        });
      }
      setStatusMessage('Reglas de protección de menores guardadas y propagadas al nodo L7.');
    } catch (err) {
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
          label={strictMinorMode ? 'PROTEGIDO' : 'ESTÁNDAR'}
        />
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

      <div className="max-w-xs">
        <label htmlFor="parental-age-threshold" className="mb-1 block text-xs font-medium text-zinc-300">
          Umbral de edad aplicable (LOPDGDD / GDPR-K)
        </label>
        <select
          id="parental-age-threshold"
          value={ageThreshold}
          onChange={(e) => setAgeThreshold(e.target.value)}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-100"
        >
          <option value="13">13 años (Estándar COPPA)</option>
          <option value="14">14 años (LOPDGDD España)</option>
          <option value="16">16 años (Estándar UE GDPR)</option>
          <option value="18">18 años (Mayoría de edad)</option>
        </select>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300"
        >
          {statusMessage}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
        >
          {saving ? 'Guardando...' : 'Aplicar salvaguardas'}
        </button>
      </div>
    </form>
  );
}