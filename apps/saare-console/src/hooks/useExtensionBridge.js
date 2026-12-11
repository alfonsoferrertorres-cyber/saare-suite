import { useState, useEffect, useCallback } from 'react';

export function useExtensionBridge(tenantId) {
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [bridgeTraces, setBridgeTraces] = useState([]);
  const [lastSyncAt, setLastSyncAt] = useState(null);

  const requestExtensionSync = useCallback(() => {
    try {
      window.postMessage(
        {
          source: 'SAARE_CONSOLE',
          type: 'SAARE_GET_EVIDENCE_TRACES',
          tenantId: String(tenantId || 'DEFAULT').toUpperCase(),
          timestamp: Date.now(),
        },
        window.location.origin
      );
    } catch {
      // Silencioso si el entorno bloquea postMessage
    }
  }, [tenantId]);

  useEffect(() => {
    const handleWindowMessage = (event) => {
      if (event.origin !== window.location.origin) return;
      const payload = event.data;
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'SAARE_EXTENSION_PONG' || payload.type === 'SAARE_EVIDENCE_TRACES_RESPONSE') {
        setExtensionConnected(true);
        setLastSyncAt(new Date().toISOString());
        if (Array.isArray(payload.traces)) {
          setBridgeTraces(payload.traces);
        }
      }
    };

    const handleCustomBridgeEvent = (event) => {
      const detail = event?.detail || {};
      setExtensionConnected(true);
      setLastSyncAt(new Date().toISOString());
      if (Array.isArray(detail.traces)) {
        setBridgeTraces(detail.traces);
      }
    };

    window.addEventListener('message', handleWindowMessage);
    window.addEventListener('saare:extension:bridge', handleCustomBridgeEvent);
    requestExtensionSync();

    return () => {
      window.removeEventListener('message', handleWindowMessage);
      window.removeEventListener('saare:extension:bridge', handleCustomBridgeEvent);
    };
  }, [requestExtensionSync]);

  return {
    extensionConnected,
    bridgeTraces,
    lastSyncAt,
    requestExtensionSync,
  };
}
