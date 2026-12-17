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
  apiBaseUrl?: string;
  authToken?: string;
  tenantId?: string;
  allowedDomains?: string[];
}

const DEFAULT_ALLOWED_DOMAINS = ["api.saare.es", "api.openai.com", "api.anthropic.com"];

function normalizeDomain(domain: string): string {
  return String(domain || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .replace(/:\d+$/, "");
}

function resolveIngestTraceUrl(apiBaseUrl?: string): string {
  const cleanBase = String(apiBaseUrl || "").trim().replace(/\/+$/, "");
  if (!cleanBase) return "/api/v1/ingest-trace";
  const normalizedBase = cleanBase
    .replace(/\/api\/v1$/i, "")
    .replace(/\/api$/i, "")
    .replace(/\/v1$/i, "");
  return `${normalizedBase}/api/v1/ingest-trace`;
}

function createTimeoutSignal(ms = 4000): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

export function useVolatileSession(options: UseVolatileSessionOptions = {}) {
  const vaultRef = useRef<VolatileSessionVault | null>(null);
  const scannerRef = useRef<OutboundScanner | null>(null);
  const gateRef = useRef<StreamRehydratorGate | null>(null);
  const allowedDomainsRef = useRef<string[]>(
    (options.allowedDomains ?? DEFAULT_ALLOWED_DOMAINS)
      .map(normalizeDomain)
      .filter(Boolean)
  );

  const [sessionId, setSessionId] = useState<string>("");
  const [active, setActive] = useState<boolean>(false);
  const [protectedEntities, setProtectedEntities] = useState<number>(0);
  const [dryRun, setDryRun] = useState<boolean>(true);
  const [allowedDomains, setAllowedDomains] = useState<string[]>(allowedDomainsRef.current);
  const [dictionaryEntries, setDictionaryEntries] = useState<CustomSessionEntry[]>([]);
  const [lastReport, setLastReport] = useState<ScanReport | null>(null);
  const [lastStreamStats, setLastStreamStats] = useState<StreamGateStats | null>(null);
  const [quarantineAlerts, setQuarantineAlerts] = useState<QuarantineAlert[]>([]);
  const [lastPurge, setLastPurge] = useState<PurgeSummary | null>(null);

  const syncDomainAllowlist = useCallback((domains: string[]) => {
    const target = scannerRef.current as
      | (OutboundScanner & { setAllowedDomains?: (d: string[]) => void })
      | null;
    if (target && typeof target.setAllowedDomains === "function") {
      target.setAllowedDomains(domains);
    }
  }, []);

  useEffect(() => {
    allowedDomainsRef.current = allowedDomains;
    syncDomainAllowlist(allowedDomains);
  }, [allowedDomains, syncDomainAllowlist]);

  const ensureVault = useCallback(
    (forcedId?: string) => {
      if (!vaultRef.current) {
        const v = new VolatileSessionVault(forcedId || options.sessionId);
        const s = new OutboundScanner(v);
        const g = new StreamRehydratorGate(v);
        vaultRef.current = v;
        scannerRef.current = s;
        gateRef.current = g;
        syncDomainAllowlist(allowedDomainsRef.current);
        setSessionId(v.sessionId);
        setActive(true);
        setProtectedEntities(v.protectedCount);
      }
      return {
        vault: vaultRef.current,
        scanner: scannerRef.current!,
        gate: gateRef.current!,
      };
    },
    [options.sessionId, syncDomainAllowlist]
  );

  useEffect(() => {
    ensureVault(options.sessionId);

    const purgeOnExit = () => {
      if (vaultRef.current) {
        vaultRef.current.purgeAndClose();
        vaultRef.current = null;
        scannerRef.current = null;
        gateRef.current = null;
      }
      setActive(false);
    };

    window.addEventListener("pagehide", purgeOnExit);
    window.addEventListener("beforeunload", purgeOnExit);

    return () => {
      window.removeEventListener("pagehide", purgeOnExit);
      window.removeEventListener("beforeunload", purgeOnExit);
      purgeOnExit();
    };
  }, [ensureVault, options.sessionId]);

  const registerEntity = useCallback(
    async (realValue: string, category = "ENT") => {
      const clean = realValue.trim();
      if (!clean) return null;
      const normalizedCat = category.trim().toUpperCase() || "ENT";
      const { vault } = ensureVault();
      const token = await vault.tokenizeEntity(clean, normalizedCat);
      setProtectedEntities(vault.protectedCount);

      setDictionaryEntries((prev) => {
        const alreadyExists = prev.some(
          (item) =>
            item.realValue.toLowerCase() === clean.toLowerCase() &&
            item.token === token
        );
        if (alreadyExists) return prev;
        return [
          {
            id: `${Date.now()}_${prev.length + 1}`,
            realValue: clean,
            category: normalizedCat,
            token,
          },
          ...prev,
        ];
      });

      return token;
    },
    [ensureVault]
  );

  const addAllowedDomain = useCallback((domain: string) => {
    const clean = normalizeDomain(domain);
    if (!clean) return;
    setAllowedDomains((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const removeAllowedDomain = useCallback((domain: string) => {
    const clean = normalizeDomain(domain);
    setAllowedDomains((prev) => prev.filter((d) => d !== clean));
  }, []);

  const inspectOutboundText = useCallback(
    async (rawText: string) => {
      const { vault, scanner } = ensureVault();
      syncDomainAllowlist(allowedDomainsRef.current);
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
            body: JSON.stringify({
              text: rawText,
              session_id: vault.sessionId,
              allowed_domains: allowedDomainsRef.current,
            }),
            signal: createTimeoutSignal(4000),
          });
        } catch {
          // Modo local en RAM sigue operativo aunque el sidecar no esté levantado
        }
      }

      return report;
    },
    [dryRun, ensureVault, options.proxyBaseUrl, syncDomainAllowlist]
  );

  const rehydrateStreamChunks = useCallback(
    (chunks: Iterable<string>) => {
      const { gate } = ensureVault();
      const output = gate.feedAll(chunks);
      const statsSnapshot: StreamGateStats = {
        ...gate.stats,
        blockedItems: Array.isArray(gate.stats.blockedItems)
          ? [...gate.stats.blockedItems]
          : [],
      };
      setLastStreamStats(statsSnapshot);

      const hasBlockedImage = output.includes(BLOCKED_IMAGE_PLACEHOLDER);
      const hasBlockedLink = output.includes(BLOCKED_LINK_PLACEHOLDER);

      if (hasBlockedImage || hasBlockedLink || statsSnapshot.quarantineTriggers > 0) {
        const kind: QuarantineAlert["kind"] = hasBlockedImage
          ? "IMAGE"
          : hasBlockedLink
            ? "LINK"
            : "UNKNOWN";
        const latestBlocked =
          statsSnapshot.blockedItems[statsSnapshot.blockedItems.length - 1];
        setQuarantineAlerts((prev) => [
          {
            id: `${Date.now()}_${prev.length + 1}`,
            timestamp: new Date().toISOString(),
            kind,
            detail: latestBlocked || `Elemento bloqueado (${kind}) en rehidratación de stream`,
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
      gateRef.current = null;
      if (summary) {
        setLastPurge(summary);
      }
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
            signal: createTimeoutSignal(4000),
          }
        );
      } catch {
        // Ignorado si no hay sidecar local activo
      }
    }

    if (options.authToken && options.tenantId) {
      try {
        await fetch(resolveIngestTraceUrl(options.apiBaseUrl), {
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
          signal: createTimeoutSignal(4000),
        });
      } catch {
        // Registro de evidencia no invasiva sin contenido
      }
    }

    // Abre una nueva sesión limpia en RAM lista para operar
    const freshVault = new VolatileSessionVault();
    const freshScanner = new OutboundScanner(freshVault);
    const freshGate = new StreamRehydratorGate(freshVault);
    vaultRef.current = freshVault;
    scannerRef.current = freshScanner;
    gateRef.current = freshGate;
    syncDomainAllowlist(allowedDomainsRef.current);

    setSessionId(freshVault.sessionId);
    setActive(true);
    setProtectedEntities(0);
    setDictionaryEntries([]);
    setLastReport(null);
    setLastStreamStats(null);
    setQuarantineAlerts([]);

    return summary;
  }, [
    options.apiBaseUrl,
    options.authToken,
    options.proxyBaseUrl,
    options.tenantId,
    sessionId,
    syncDomainAllowlist,
  ]);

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