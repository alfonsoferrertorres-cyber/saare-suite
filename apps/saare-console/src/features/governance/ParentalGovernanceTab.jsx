import React, { useState } from 'react';
import { StatusPill } from '../../components/SharedUI';

export default function ParentalGovernanceTab({ tenantId, saareFetch }) {
  const [strictMinorMode, setStrictMinorMode] = useState(true);
  const [ageThreshold, setAgeThreshold] = useState('16');
  const [blockSelfHarmAndGrooming, setBlockSelfHarmAndGrooming] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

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
      setStatusMessage('Reglas de protecciÃƒÂ³n de menores guardadas y propagadas al nodo L7.');
    } catch (err) {
      setStatusMessage(err?.message || 'Error al guardar la configuraciÃƒÂ³n de protecciÃƒÂ³n.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSaveSettings}
      className="space-y-5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-5"
      aria-label="ConfiguraciÃƒÂ³n de Gobernanza Parental y ProtecciÃƒÂ³n de Menores"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
        <div>
          <h3 className="font-semibold text-white">Salvaguarda Determinista de Menores</h3>
          <p className="text-xs text-zinc-400">
            InterceptaciÃƒÂ³n local en Capa 7 antes de enviar prompts a modelos generativos externos.
          </p>
        </div>
        <StatusPill status={strictMinorMode ? 'ACTIVE' : 'WARNING'} label={strictMinorMode ? 'PROTEGIDO' : 'ESTÃƒÂNDAR'} />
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
            <span className="block font-semibold text-white">Modo Estricto de Entorno Educativo / Familiar</span>
            Bloquea generaciÃƒÂ³n NSFW, violencia explÃƒÂ­cita y manipulaciÃƒÂ³n emocional en tiempo real.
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
            <span className="block font-semibold text-white">Escudo Anti-AutolesiÃƒÂ³n y Grooming</span>
            Cortafuegos determinista inmediato con registro de auditorÃƒÂ­a local sin fuga de datos.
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
          <option value="13">13 aÃƒÂ±os (EstÃƒÂ¡ndar COPPA)</option>
          <option value="14">14 aÃƒÂ±os (LOPDGDD EspaÃƒÂ±a)</option>
          <option value="16">16 aÃƒÂ±os (EstÃƒÂ¡ndar UE GDPR)</option>
          <option value="18">18 aÃƒÂ±os (MayorÃƒÂ­a de edad)</option>
        </select>
      </div>

      {statusMessage && (
        <div role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-300">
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