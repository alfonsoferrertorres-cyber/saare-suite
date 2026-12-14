import React, { useMemo, useRef, useState } from 'react';
import { SessionVault, OutboundScanner, StreamRehydratorGate } from '@saare/l7-core-ts';
import { VaultStatusBadge } from './VaultStatusBadge';
import { EntityDictionary } from './EntityDictionary';
import { BlindPayloadModal } from './BlindPayloadModal';

export function RamShieldPanel({ promptText, onSendBlindPayload }) {
  const [sessionVersion, setSessionVersion] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [entities, setEntities] = useState(['Iberdrola', 'Proyecto Muro']);
  const [allowedDomains, setAllowedDomains] = useState(['boe.es']);
  const [dryRunOpen, setDryRunOpen] = useState(false);
  const [dryRunData, setDryRunData] = useState({ blind: '', count: 0 });

  const sessionIdRef = useRef(`ses_${crypto.randomUUID().slice(0, 8)}`);

  const { vault, scanner, gate } = useMemo(() => {
    const v = new SessionVault(entities);
    return {
      vault: v,
      scanner: new OutboundScanner(v),
      gate: new StreamRehydratorGate(v, allowedDomains)
    };
  }, [sessionVersion]);

  const handleAddEntity = (entity) => {
    vault.registerEntity(entity);
    setEntities([...vault.getKnownEntities()]);
    setIsActive(true);
  };

  const handleAddDomain = (domain) => {
    const updated = Array.from(new Set([...allowedDomains, domain]));
    gate.setAllowedDomains(updated);
    setAllowedDomains(updated);
  };

  const handleDryRun = async () => {
    const res = await scanner.sanitizeOutboundWithStats(promptText || '');
    setDryRunData({ blind: res.sanitizedText, count: res.entitiesShieldedCount });
    setDryRunOpen(true);
  };

  const handlePurgeRam = async () => {
    vault.purgeRam();
    setEntities([]);
    setIsActive(false);

    // Purga sincronizada en proxy local si está activo
    try {
      await fetch('http://127.0.0.1:8787', {
        method: 'DELETE',
        headers: { 'X-Saare-Session-ID': sessionIdRef.current }
      });
    } catch {
      // Proxy local no activo; la RAM del navegador ya fue purgada
    }

    sessionIdRef.current = `ses_${crypto.randomUUID().slice(0, 8)}`;
    setSessionVersion((v) => v + 1);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <VaultStatusBadge
        sessionId={sessionIdRef.current}
        isActive={isActive}
        entitiesCount={entities.length}
        exfiltrationBlocks={gate.exfiltrationBlocks}
        onPurgeRam={handlePurgeRam}
      />

      <EntityDictionary
        entities={entities}
        allowedDomains={allowedDomains}
        onAddEntity={handleAddEntity}
        onAddDomain={handleAddDomain}
      />

      <div style={{ display: 'flex', gap: '8px' }}>
        <button type="button" onClick={handleDryRun}>
          Inspeccionar Dry-Run (Qué ve el LLM)
        </button>
      </div>

      <BlindPayloadModal
        isOpen={dryRunOpen}
        originalPrompt={promptText || ''}
        blindPayload={dryRunData.blind}
        shieldedCount={dryRunData.count}
        onClose={() => setDryRunOpen(false)}
        onConfirmSend={
          onSendBlindPayload
            ? () => {
                setDryRunOpen(false);
                onSendBlindPayload(dryRunData.blind);
              }
            : undefined
        }
      />
    </div>
  );
}