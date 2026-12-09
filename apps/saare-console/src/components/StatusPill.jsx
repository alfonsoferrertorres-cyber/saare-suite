import React from 'react';

const POSITIVE_STATUSES = new Set([
  'ACTIVE',
  'ACTIVA',
  'VERIFIED',
  'OK',
  'PASS',
  'COMPLIANT',
  'CONFORME',
  'SEALED',
  'ONLINE',
  'ALLOW',
  'PERMITIDO'
]);

const WARNING_STATUSES = new Set([
  'WARNING',
  'PARTIAL',
  'PENDING',
  'DEGRADED',
  'REVIEW',
  'WARN'
]);

const NEGATIVE_STATUSES = new Set([
  'ERROR',
  'CRITICAL',
  'REVOKED',
  'BLOCKED',
  'OFFLINE',
  'FAIL',
  'FAILED',
  'NON_COMPLIANT',
  'DENY',
  'RECHAZADO',
  'LOCKED',
  'LOCKDOWN',
  'EXPIRED'
]);

export function StatusPill({ status, label, className = '' }) {
  const normalized = String(status || '')
    .trim()
    .toUpperCase();

  let toneClasses = 'border-zinc-700 bg-zinc-900 text-zinc-300';
  if (POSITIVE_STATUSES.has(normalized)) {
    toneClasses = 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300';
  } else if (WARNING_STATUSES.has(normalized)) {
    toneClasses = 'border-amber-500/40 bg-amber-950/50 text-amber-300';
  } else if (NEGATIVE_STATUSES.has(normalized)) {
    toneClasses = 'border-red-500/40 bg-red-950/50 text-red-300';
  }

  const displayText = label || (status ? String(status) : 'UNKNOWN');

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${toneClasses} ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {displayText}
    </span>
  );
}

export function ProgressBar({ value = 0, max = 100, label = '', variant = 'default' }) {
  const numericValue = Number(value);
  const numericMax = Number(max);
  const safeMax = Number.isFinite(numericMax) && numericMax > 0 ? numericMax : 100;
  const safeVal = Number.isFinite(numericValue) ? numericValue : 0;
  const pct = Math.max(0, Math.min(100, Math.round((safeVal / safeMax) * 100)));

  let barColor = 'bg-red-600';
  if (variant === 'emerald') {
    barColor = 'bg-emerald-500';
  } else if (variant === 'amber') {
    barColor = 'bg-amber-500';
  } else if (variant === 'red' || variant === 'danger') {
    barColor = 'bg-red-600';
  } else if (pct >= 80) {
    barColor = 'bg-emerald-500';
  } else if (pct >= 50) {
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

export default { StatusPill, ProgressBar };