import React from 'react';

export interface VaultStatusBadgeProps {
  sessionId: string;
  isActive: boolean;
  entitiesCount: number;
  exfiltrationBlocks: number;
  onPurgeRam: () => void;
}

export const VaultStatusBadge: React.FC<VaultStatusBadgeProps> = ({
  sessionId,
  isActive,
  entitiesCount,
  exfiltrationBlocks,
  onPurgeRam
}) => {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '10px 14px',
        borderRadius: '8px',
        border: `1px solid ${isActive ? '#0ea5e9' : '#64748b'}`,
        backgroundColor: '#0f172a',
        color: '#f8fafc',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '12px'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <span
          style={{
            display: 'inline-block',
            width: '9px',
            height: '9px',
            borderRadius: '50%',
            backgroundColor: isActive ? '#22c55e' : '#ef4444'
          }}
        />
        <strong>{isActive ? 'RAM SHIELD ACTIVO (ZERO-DISK)' : 'RAM PURGADA'}</strong>
        <span style={{ color: '#94a3b8' }}>ID: {sessionId}</span>
        <span style={{ color: '#38bdf8' }}>Entidades: {entitiesCount}</span>
        <span style={{ color: exfiltrationBlocks > 0 ? '#f59e0b' : '#94a3b8' }}>
          Bloqueos MD: {exfiltrationBlocks}
        </span>
      </div>

      <button
        type="button"
        onClick={onPurgeRam}
        style={{
          padding: '6px 12px',
          borderRadius: '6px',
          border: '1px solid #ef4444',
          backgroundColor: '#7f1d1d',
          color: '#fecaca',
          fontWeight: 700,
          cursor: 'pointer'
        }}
      >
        Purgar RAM (0x00)
      </button>
    </div>
  );
};