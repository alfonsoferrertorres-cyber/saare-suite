import { useCallback, useEffect, useRef, useState } from "react";
import {
  BLOCKED_IMAGE_PLACEHOLDER,
  BLOCKED_LINK_PLACEHOLDER,
  OutboundScanner,
  StreamRehydratorGate,
  VolatileSessionVault,
  type PurgeSummary,
  type ScanReport,
  type StreamGateStats,
} from "../../../../packages/saare-l7-engine/src";

export interface CustomSessionEntry {
  id: string;
  realValue: string;
  category: string;
  token: string;
}

export interface QuarantineAlert {
  id: string;
  timestamp: string;
  kind: "IMAGE" | "LINK" | "UNKNOWN";
  detail: string;
}

export interface UseVolatileSessionOptions {
  sessionId?: string;
  proxyBaseUrl?: string; // ej. "http://127.0.0.1:8787"
  authToken?: string;
  tenantId?: string;
  allowedDomains?: string[];
}

export function useVolatileSession(options: UseVolatileSessionOptions = {}) {
  const vaultRef = useRef<VolatileSessionVault | null>(null);
  const scannerRef = useRef<OutboundScanner | null>(null);

  const [sessionId, setSessionId] = useState<string>("");
  const [active, setActive] = useState<boolean>(false);
  const [protectedEntities, setProtectedEntities] = useState<number>(0);
  const [dryRun, setDryRun] = useState<boolean>(true);
  const [allowedDomains, setAllowedDomains] = useState<string[]>(
    options.allowedDomains ?? ["api.saare.es", "api.openai.com", "api.anthropic.com"]
  );
  const [dictionaryEntries, setDictionaryEntries] = useState<CustomSessionEntry[]>([]);
  const [lastReport, setLastReport] = useState<ScanReport | null>(null);
  const [lastStreamStats, setLastStreamStats] = useState<StreamGateStats | null>(null);
  const [quarantineAlerts, setQuarantineAlerts] = useState<QuarantineAlert[]>([]);
  const [lastPurge, setLastPurge] = useState<PurgeSummary | null>(null);

  const ensureVault = useCallback(
    (forcedId?: string) => {
      if (!vaultRef.current) {
        const v = new VolatileSessionVault(forcedId || options.sessionId);
        vaultRef.current = v;
        scannerRef.current = new OutboundScanner(v);
        setSessionId(v.sessionId);
        setActive(true);
        setProtectedEntities(v.protectedCount);
      }
      return {
        vault: vaultRef.current,
        scanner: scannerRef.current!,
      };
    },
    [options.sessionId]
  );

  useEffect(() => {
    ensureVault(options.sessionId);

    const onUnload = () => {
      if (vaultRef.current) {
        vaultRef.current.purgeAndClose();
        vaultRef.current = null;
        scannerRef.current = null;
      }
    };

    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);

    return () => {
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
      onUnload();
    };
  }, [ensureVault, options.sessionId]);

  const registerEntity = useCallback(
    async (realValue: string, category = "ENT") => {
      const clean = realValue.trim();
      if (!clean) return null;
      const { vault } = ensureVault();
      const token = await vault.tokenizeEntity(clean, category);
      setProtectedEntities(vault.protectedCount);
      setDictionaryEntries((prev) => [
        {
          id: `${Date.now()}_${prev.length + 1}`,
          realValue: clean,
          category: category.trim().toUpperCase() || "ENT",
          token,
        },
        ...prev,
      ]);
      return token;
    },
    [ensureVault]
  );

  const addAllowedDomain = useCallback((domain: string) => {
    const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
    if (!clean) return;
    setAllowedDomains((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const removeAllowedDomain = useCallback((domain: string) => {
    setAllowedDomains((prev) => prev.filter((d) => d !== domain));
  }, []);

  const inspectOutboundText = useCallback(
    async (rawText: string) => {
      const { vault, scanner } = ensureVault();
      const report = await scanner.scanAndSanitize(rawText);
      setLastReport(report);
      setProtectedEntities(vault.protectedCount);

      if (dryRun && options.proxyBaseUrl) {
        try {
          await fetch(`${options.proxyBaseUrl.replace(/\/+$/, "")}/v1/sanitize`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Saare-Session-Id": vault.sessionId,
              "X-Saare-Dry-Run": "1",
            },
            body: JSON.stringify({ text: rawText, session_id: vault.sessionId }),
          }).catch(() => {});
        } catch {
          // Modo local en RAM sigue operativo aunque el sidecar no esté levantado
        }
      }

      return report;
    },
    [dryRun, ensureVault, options.proxyBaseUrl]
  );

  const rehydrateStreamChunks = useCallback(
    (chunks: Iterable<string>) => {
      const { vault } = ensureVault();
      const gate = new StreamRehydratorGate(vault);
      const output = gate.feedAll(chunks);
      setLastStreamStats({ ...gate.stats });

      if (
        output.includes(BLOCKED_IMAGE_PLACEHOLDER) ||
        output.includes(BLOCKED_LINK_PLACEHOLDER) ||
        gate.stats.quarantineTriggers > 0
      ) {
        const kind: QuarantineAlert["kind"] = output.includes(BLOCKED_IMAGE_PLACEHOLDER)
          ? "IMAGE"
          : output.includes(BLOCKED_LINK_PLACEHOLDER)
            ? "LINK"
            : "UNKNOWN";
        setQuarantineAlerts((prev) => [
          {
            id: `${Date.now()}_${prev.length + 1}`,
            timestamp: new Date().toISOString(),
            kind,
            detail: gate.stats.blockedItems[gate.stats.blockedItems.length - 1] || output.slice(0, 120),
          },
          ...prev,
        ]);
      }

      return output;
    },
    [ensureVault]
  );

  const purgeImmediate = useCallback(async () => {
    const currentId = vaultRef.current?.sessionId || sessionId;
    let summary: PurgeSummary | null = null;

    if (vaultRef.current) {
      summary = vaultRef.current.purgeAndClose();
      vaultRef.current = null;
      scannerRef.current = null;
      setLastPurge(summary);
    }

    if (options.proxyBaseUrl && currentId) {
      try {
        await fetch(
          `${options.proxyBaseUrl.replace(/\/+$/, "")}/v1/session?session_id=${encodeURIComponent(currentId)}`,
          {
            method: "DELETE",
            headers: {
              "X-Saare-Session-Id": currentId,
            },
          }
        ).catch(() => {});
      } catch {
        // Ignorado si no hay sidecar local activo
      }
    }

    if (options.authToken && options.tenantId) {
      try {
        await fetch("/api/v1/ingest-trace", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${options.authToken}`,
            "x-saare-tenant": options.tenantId,
          },
          body: JSON.stringify({
            evidence_hash: `purge_${currentId}_${Date.now()}`,
            detox_status: "ZERO_FILL_PURGED",
            scenario_id: "VOLATILE_SESSION_PURGE",
            verdict: "ALLOW",
          }),
        }).catch(() => {});
      } catch {
        // Opcional: registro de evidencia no invasiva sin contenido
      }
    }

    // Abre una nueva sesión limpia en RAM lista para operar
    const fresh = new VolatileSessionVault();
    vaultRef.current = fresh;
    scannerRef.current = new OutboundScanner(fresh);
    setSessionId(fresh.sessionId);
    setActive(true);
    setProtectedEntities(0);
    setDictionaryEntries([]);
    setLastReport(null);
    setLastStreamStats(null);

    return summary;
  }, [options.authToken, options.proxyBaseUrl, options.tenantId, sessionId]);

  return {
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
  };
}