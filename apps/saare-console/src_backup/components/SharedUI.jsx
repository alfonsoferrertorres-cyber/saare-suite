import React from 'react';

export function StatusPill({ status, label, className = '' }) {
  const normalized = String(status || '').toUpperCase();

  let toneClasses = 'border-zinc-700 bg-zinc-900 text-zinc-300';
  if (['ACTIVE', 'VERIFIED', 'OK', 'PASS', 'COMPLIANT', 'SEALED', 'ONLINE'].includes(normalized)) {
    toneClasses = 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300';
  } else if (['WARNING', 'PARTIAL', 'PENDING', 'DEGRADED', 'REVIEW'].includes(normalized)) {
    toneClasses = 'border-amber-500/40 bg-amber-950/50 text-amber-300';
  } else if (['ERROR', 'CRITICAL', 'REVOKED', 'BLOCKED', 'OFFLINE', 'FAIL', 'NON_COMPLIANT'].includes(normalized)) {
    toneClasses = 'border-red-500/40 bg-red-950/50 text-red-300';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${toneClasses} ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label || status || 'UNKNOWN'}
    </span>
  );
}

export function ProgressBar({ value = 0, max = 100, label = '', variant = 'default' }) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, Math.round((Number(value || 0) / safeMax) * 100)));

  let barColor = 'bg-red-600';
  if (variant === 'emerald' || pct >= 80) {
    barColor = 'bg-emerald-500';
  } else if (variant === 'amber' || pct >= 50) {
    barColor = 'bg-amber-500';
  }

  return (
    <div className="w-full">
      {label ? (
        <div className="mb-1 flex items-center justify-between text-xs text-zinc-400">
          <span>{label}</span>
          <span className="font-mono text-zinc-200">{pct}%</span>
        </div>
      ) : null}
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-zinc-800/90"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label || 'Progreso'}
      >
        <div
          className={`h-full transition-all duration-300 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}