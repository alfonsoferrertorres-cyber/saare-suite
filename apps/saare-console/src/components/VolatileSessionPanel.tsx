import React, { useState } from "react";
import {
  useVolatileSession,
  type UseVolatileSessionOptions,
} from "../hooks/useVolatileSession";

export interface VolatileSessionPanelProps {
  sessionOptions?: UseVolatileSessionOptions;
}

export function VolatileSessionPanel({ sessionOptions = {} }: VolatileSessionPanelProps) {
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
    rehydrateStreamChunks,
    lastReport,
    lastStreamStats,
    quarantineAlerts,
    lastPurge,
    purgeImmediate,
  } = useVolatileSession(sessionOptions);

  const [realValue, setRealValue] = useState("");
  const [category, setCategory] = useState("PII");
  const [outboundText, setOutboundText] = useState("");
  const [streamInput, setStreamInput] = useState("");
  const [rehydratedOutput, setRehydratedOutput] = useState("");
  const [newDomain, setNewDomain] = useState("");
  const [busy, setBusy] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!realValue.trim() || busy) return;
    setBusy(true);
    try {
      await registerEntity(realValue, category);
      setRealValue("");
    } finally {
      setBusy(false);
    }
  };

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!outboundText.trim() || busy) return;
    setBusy(true);
    try {
      await inspectOutboundText(outboundText);
    } finally {
      setBusy(false);
    }
  };

  const handleRehydrate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!streamInput) return;
    const chunks = streamInput.split(/(?<=\s)/);
    const out = rehydrateStreamChunks(chunks);
    setRehydratedOutput(out);
  };

  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    addAllowedDomain(newDomain);
    setNewDomain("");
  };

  const handlePurge = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await purgeImmediate();
      setRehydratedOutput("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel space-y-6">
      <div className="panel-title">
        <span>BÓVEDA DE SESIÓN VOLÁTIL (RAM)</span>
        <span>{active ? "ACTIVA" : "INACTIVA"}</span>
      </div>

      <div className="executive-kpis">
        <div className="kpi">
          <span>Session ID</span>
          <b className="text-xs break-all">{sessionId || "—"}</b>
        </div>
        <div className="kpi green">
          <span>Entidades Protegidas</span>
          <b>{protectedEntities}</b>
        </div>
        <div className="kpi amber">
          <span>Alertas Cuarentena</span>
          <b>{quarantineAlerts.length}</b>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={dryRun}
            onChange={(e) => setDryRun(e.target.checked)}
          />
          <span>Modo Dry-Run / Inspección previa</span>
        </label>

        <button
          type="button"
          onClick={handlePurge}
          disabled={busy}
          className="secondary text-xs"
        >
          {busy ? "Purgando..." : "Purgar Sesión en RAM"}
        </button>
      </div>

      <form onSubmit={handleRegister} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <input
          type="text"
          value={realValue}
          onChange={(e) => setRealValue(e.target.value)}
          placeholder="Dato sensible a tokenizar..."
          className="sm:col-span-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white"
        />
        <input
          type="text"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Categoría (PII, KEY...)"
          className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono"
        />
        <button type="submit" disabled={busy} className="primary text-xs">
          Tokenizar
        </button>
      </form>

      {dictionaryEntries.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-mono text-slate-400">Diccionario en sesión</div>
          <div className="max-h-36 overflow-y-auto space-y-1 text-xs font-mono bg-slate-950/70 p-3 rounded-lg border border-slate-800">
            {dictionaryEntries.map((entry) => (
              <div key={entry.id} className="flex justify-between gap-2 text-slate-300">
                <span>[{entry.category}] {entry.realValue}</span>
                <span className="text-cyan-400">{entry.token}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleInspect} className="space-y-3">
        <div className="text-xs font-mono text-slate-400">Inspección de texto saliente</div>
        <textarea
          rows={3}
          value={outboundText}
          onChange={(e) => setOutboundText(e.target.value)}
          placeholder="Texto a escanear y sanitizar antes de salir..."
          className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-white"
        />
        <button type="submit" disabled={busy} className="primary text-xs">
          Escanear y Sanitizar
        </button>
        {lastReport && (
          <pre className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-slate-300 overflow-x-auto">
            {JSON.stringify(lastReport, null, 2)}
          </pre>
        )}
      </form>

      <form onSubmit={handleRehydrate} className="space-y-3">
        <div className="text-xs font-mono text-slate-400">Rehidratación de stream</div>
        <textarea
          rows={2}
          value={streamInput}
          onChange={(e) => setStreamInput(e.target.value)}
          placeholder="Fragmento o stream entrante para rehidratar..."
          className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-white"
        />
        <button type="submit" className="secondary text-xs">
          Rehidratar Stream
        </button>
        {rehydratedOutput && (
          <pre className="bg-slate-950 border border-slate-800 rounded-lg p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto whitespace-pre-wrap">
            {rehydratedOutput}
          </pre>
        )}
        {lastStreamStats && (
          <div className="text-[11px] font-mono text-slate-400">
            Cuarentenas: {lastStreamStats.quarantineTriggers} · Bloqueados: {lastStreamStats.blockedItems?.length || 0}
          </div>
        )}
      </form>

      <div className="space-y-2">
        <div className="text-xs font-mono text-slate-400">Dominios permitidos</div>
        <form onSubmit={handleAddDomain} className="flex gap-2">
          <input
            type="text"
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
            placeholder="ejemplo.com"
            className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
          />
          <button type="submit" className="secondary text-xs">
            Añadir
          </button>
        </form>
        <div className="flex flex-wrap gap-2 pt-1">
          {allowedDomains.map((dom) => (
            <span
              key={dom}
              className="inline-flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-md px-2.5 py-1 text-xs font-mono text-cyan-300"
            >
              {dom}
              <button
                type="button"
                onClick={() => removeAllowedDomain(dom)}
                className="text-slate-500 hover:text-red-400 cursor-pointer"
                aria-label={`Quitar ${dom}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>

      {lastPurge && (
        <div className="text-xs font-mono text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-3">
          Último purgado completado en sesión.
        </div>
      )}
    </section>
  );
}

export default VolatileSessionPanel;