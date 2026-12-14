import React from 'react';

export interface BlindPayloadModalProps {
  isOpen: boolean;
  originalPrompt: string;
  blindPayload: string;
  shieldedCount: number;
  onClose: () => void;
  onConfirmSend?: () => void;
}

export const BlindPayloadModal: React.FC<BlindPayloadModalProps> = ({
  isOpen,
  originalPrompt,
  blindPayload,
  shieldedCount,
  onClose,
  onConfirmSend
}) => {
  if (!isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(2, 6, 23, 0.82)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 9999
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '760px',
          borderRadius: '10px',
          border: '1px solid #0284c7',
          backgroundColor: '#0f172a',
          color: '#f8fafc',
          padding: '20px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '16px' }}>
            Inspección Dry-Run L7 — Elementos blindados: {shieldedCount}
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              fontSize: '16px'
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ marginBottom: '12px' }}>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
            Entrada local en RAM (nunca abandona el nodo):
          </div>
          <pre
            style={{
              margin: 0,
              padding: '10px',
              borderRadius: '6px',
              backgroundColor: '#020617',
              whiteSpace: 'pre-wrap',
              fontSize: '12px',
              color: '#cbd5e1'
            }}
          >
            {originalPrompt}
          </pre>
        </div>

        <div style={{ marginBottom: '16px' }}>
          <div style={{ fontSize: '12px', color: '#38bdf8', marginBottom: '4px' }}>
            Payload ciego que verá el LLM remoto:
          </div>
          <pre
            style={{
              margin: 0,
              padding: '10px',
              borderRadius: '6px',
              border: '1px solid #0369a1',
              backgroundColor: '#020617',
              whiteSpace: 'pre-wrap',
              fontSize: '12px',
              color: '#7dd3fc'
            }}
          >
            {blindPayload}
          </pre>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #475569',
              backgroundColor: 'transparent',
              color: '#e2e8f0',
              cursor: 'pointer'
            }}
          >
            Cerrar
          </button>
          {onConfirmSend && (
            <button
              type="button"
              onClick={onConfirmSend}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: '#0284c7',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Autorizar envío ciego
            </button>
          )}
        </div>
      </div>
    </div>
  );
};