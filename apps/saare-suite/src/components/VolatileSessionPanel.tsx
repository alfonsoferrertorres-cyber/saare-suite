import React, { useState } from "react";
import { useVolatileSession } from "../hooks/useVolatileSession";

export const VolatileSessionPanel: React.FC = () => {
  const {
    active,
    sessionId,
    protectedEntities,
    dryRun,
    setDryRun,
    allowedDomains,
    addAllowedDomain,
    removeAllowedDomain,
    dictionaryEntries,
    registerEntity,
    inspectOutboundText,
    lastReport,
    quarantineAlerts,
    lastPurge,
    purgeImmediate,
  } = useVolatileSession();

  const [entityInput, setEntityInput] = useState("");
  const [entityCategory, setEntityCategory] = useState("ORG");
  const [domainInput, setDomainInput] = useState("");
  const [previewInput, setPreviewInput] = useState(
    "Según artículo 14 y 15 %, Cliente Acme SL firma 12500 € el 15/12/2026 con P = x ** 2."
  );

  const handleAddEntity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entityInput.trim()) return;
    await registerEntity(entityInput, entityCategory);
    setEntityInput("");
  };

  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainInput.trim()) return;
    addAllowedDomain(domainInput);
    setDomainInput("");
  };

  const handlePreview = async () => {
    await inspectOutboundText(previewInput);
  };

  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900 p-4 text-slate-100 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-400">
            Bóveda Volátil en RAM (Zero-Disk)
          </h3>
          <p className="text-xs text-slate-400">
            Estado: <strong>{active ? "ACTIVA EN RAM" : "INACTIVA"}</strong> · Sesión:{" "}
            <code className="text-slate-200">{sessionId || "—"}</code> · Entidades protegidas:{" "}
            <strong className="text-emerald-300">{protectedEntities}</strong>
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
              className="rounded border-slate-600"
            />
            Dry-Run (vista previa)
          </label>

          <button
            type="button"
            onClick={() => void purgeImmediate()}
            className="rounded bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
          >
            Purga Inmediata zero-fill
          </button>
        </div>
      </div>

      {lastPurge && (
        <div className="rounded border border-emerald-700/60 bg-emerald-950/40 px-3 py-2 text-xs text-emerald-200">
          Última purga zero-fill: sesión <code>{lastPurge.sessionId}</code> · entidades limpiadas:{" "}
          <strong>{lastPurge.clearedEntities}</strong>.
        </div>
      )}

      {quarantineAlerts.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-amber-300">
            Alertas de Cuarentena Anti-Exfiltración ({quarantineAlerts.length})
          </div>
          {quarantineAlerts.slice(0, 3).map((alert) => (
            <div
              key={alert.id}
              className="rounded border border-amber-600/60 bg-amber-950/40 px-3 py-2 text-xs text-amber-200"
            >
              <strong>[{alert.kind}]</strong> {alert.detail}
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <form onSubmit={(e) => void handleAddEntity(e)} className="space-y-2 rounded border border-slate-800 p-3">
          <div className="text-xs font-semibold text-slate-200">Diccionario de Sesión en RAM</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={entityInput}
              onChange={(e) => setEntityInput(e.target.value)}
              placeholder="Entidad, cliente o secreto..."
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            />
            <select
              value={entityCategory}
              onChange={(e) => setEntityCategory(e.target.value)}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="ORG">ORG</option>
              <option value="ENT">ENT</option>
              <option value="SEC">SEC</option>
              <option value="NONLIN">NONLIN</option>
            </select>
            <button
              type="submit"
              className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              Alta
            </button>
          </div>
          {dictionaryEntries.length > 0 && (
            <ul className="max-h-28 overflow-y-auto space-y-1 pt-1 text-xs text-slate-300">
              {dictionaryEntries.map((item) => (
                <li key={item.id} className="flex justify-between border-b border-slate-800/70 py-0.5">
                  <span className="truncate pr-2">
                    [{item.category}] {item.realValue}
                  </span>
                  <code className="text-emerald-300">{item.token}</code>
                </li>
              ))}
            </ul>
          )}
        </form>

        <form onSubmit={handleAddDomain} className="space-y-2 rounded border border-slate-800 p-3">
          <div className="text-xs font-semibold text-slate-200">Dominios Permitidos (allowed_domains)</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="ej. api.saare.es"
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
            />
            <button
              type="submit"
              className="rounded bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-600 cursor-pointer"
            >
              Añadir
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {allowedDomains.map((dom) => (
              <span
                key={dom}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-200"
              >
                {dom}
                <button
                  type="button"
                  onClick={() => removeAllowedDomain(dom)}
                  className="text-slate-400 hover:text-rose-400 cursor-pointer"
                  aria-label={`Quitar ${dom}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </form>
      </div>

      <div className="space-y-2 rounded border border-slate-800 p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">
            Vista Previa de Payload Ciego (Dry-Run en RAM)
          </span>
          <button
            type="button"
            onClick={() => void handlePreview()}
            className="rounded bg-sky-600 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-500 cursor-pointer"
          >
            Simular envío
          </button>
        </div>
        <textarea
          rows={2}
          value={previewInput}
          onChange={(e) => setPreviewInput(e.target.value)}
          className="w-full rounded border border-slate-700 bg-slate-950 p-2 text-xs text-slate-100"
        />
        {lastReport && (
          <div className="space-y-1 rounded bg-slate-950 p-2.5 text-xs border border-slate-800">
            <div className="text-slate-400">
              Reemplazos: <strong>{lastReport.replacementsCount}</strong> · Cláusulas no lineales:{" "}
              <strong>{lastReport.nonlinearClausesDetected}</strong>
            </div>
            <pre className="whitespace-pre-wrap break-words font-mono text-emerald-300">
              {lastReport.sanitizedText}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
};