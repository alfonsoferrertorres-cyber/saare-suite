import { useState, useEffect, useCallback } from 'react';

function normalizeTenant(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
}

function isAuditableBridgeTrace(item) {
  if (!item || typeof item !== 'object') return false;

  const rawVerdict = String(
    item.verdict || item.final_decision || item.decision || item.status || ''
  )
    .trim()
    .toUpperCase();

  const hashVal = String(
    item.hash ||
      item.ms3v_hash ||
      item.canonical_jcs_sha256 ||
      item.sha256 ||
      item.merkleRoot ||
      item.merkle_root ||
      item.leafHash ||
      item.evidenceHash ||
      ''
  ).trim();

  const inputVal = String(
    item.input ??
      item.prompt ??
      item.sanitizedPrompt ??
      item.sanitized_payload ??
      item.payload?.prompt ??
      ''
  ).trim();

  const outputVal = String(
    item.output ??
      item.responseOutput ??
      item.response ??
      item.reason ??
      item.error ??
      ''
  ).trim();

  const isEmptySyncStatus =
    ['NODE_SYNCED', 'NODO_SINCRONIZADO', 'NODE_LINKED', 'NODE_DISCONNECTED', 'SYNCED'].includes(
      rawVerdict
    ) &&
    !hashVal &&
    !inputVal &&
    !outputVal;

  return !isEmptySyncStatus;
}

export function useExtensionBridge(tenantId) {
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [bridgeTraces, setBridgeTraces] = useState([]);
  const [lastSyncAt, setLastSyncAt] = useState(null);

  const normalizedTenant = normalizeTenant(tenantId);

  const requestExtensionSync = useCallback(() => {
    try {
      window.postMessage(
        {
          source: 'SAARE_CONSOLE',
          type: 'SAARE_GET_EVIDENCE_TRACES',
          tenantId: normalizedTenant || '',
          timestamp: Date.now(),
        },
        window.location.origin
      );
    } catch {
      // Silencioso si el entorno bloquea postMessage
    }
  }, [normalizedTenant]);

  useEffect(() => {
    const ingestPayload = (payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (
        payload.type !== 'SAARE_EXTENSION_PONG' &&
        payload.type !== 'SAARE_EVIDENCE_TRACES_RESPONSE' &&
        !Array.isArray(payload.traces)
      ) {
        return;
      }

      const payloadTenant = normalizeTenant(
        payload.tenantId || payload.tenant_id || payload.tenant || ''
      );
      if (normalizedTenant && payloadTenant && payloadTenant !== normalizedTenant) {
        return;
      }

      setExtensionConnected(true);
      setLastSyncAt(new Date().toISOString());

      if (Array.isArray(payload.traces)) {
        const scoped = payload.traces.filter((t) => {
          if (!isAuditableBridgeTrace(t)) return false;
          if (!normalizedTenant) return true;
          const tTenant = normalizeTenant(
            t?.tenantId || t?.tenant_id || t?.tenant || ''
          );
          return tTenant === normalizedTenant;
        });
        setBridgeTraces(scoped);
      }
    };

    const handleWindowMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      ingestPayload(event.data);
    };

    const handleCustomBridgeEvent = (event) => {
      ingestPayload(event?.detail || {});
    };

    window.addEventListener('message', handleWindowMessage);
    window.addEventListener('saare:extension:bridge', handleCustomBridgeEvent);
    requestExtensionSync();

    return () => {
      window.removeEventListener('message', handleWindowMessage);
      window.removeEventListener('saare:extension:bridge', handleCustomBridgeEvent);
    };
  }, [normalizedTenant, requestExtensionSync]);

  return {
    extensionConnected,
    bridgeTraces,
    lastSyncAt,
    requestExtensionSync,
  };
}