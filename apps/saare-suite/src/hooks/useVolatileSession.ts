import { useCallback, useState } from "react";

export interface DictionaryEntry {
  id: string;
  label: string;
  category: string;
  token: string;
}

export interface QuarantineAlert {
  id: string;
  kind: string;
  detail: string;
}

export interface OutboundInspectionReport {
  replacementsCount: number;
  nonlinearClausesDetected: number;
  sanitizedText: string;
}

export interface PurgeRecord {
  sessionId: string;
  clearedEntities: number;
}

export function useVolatileSession() {
  const [active, setActive] = useState<boolean>(true);
  const [sessionId, setSessionId] = useState<string>("VOL-MEM-01");
  const [dryRun, setDryRun] = useState<boolean>(false);
  const [allowedDomains, setAllowedDomains] = useState<string[]>(["saare.local"]);
  const [dictionaryEntries, setDictionaryEntries] = useState<DictionaryEntry[]>([]);
  const [lastReport, setLastReport] = useState<OutboundInspectionReport>({
    replacementsCount: 0,
    nonlinearClausesDetected: 0,
    sanitizedText: "",
  });
  const [quarantineAlerts] = useState<QuarantineAlert[]>([]);
  const [lastPurge, setLastPurge] = useState<PurgeRecord | null>(null);

  const registerEntity = useCallback(async (label: string, category: string) => {
    const clean = String(label || "").trim();
    if (!clean) return;
    const idx = dictionaryEntries.length + 1;
    const token = `[${String(category || "ENT").toUpperCase()}_${idx}]`;
    setDictionaryEntries((prev) => [
      ...prev,
      { id: `${Date.now()}-${idx}`, label: clean, category: String(category || "ENT"), token },
    ]);
  }, [dictionaryEntries.length]);

  const addAllowedDomain = useCallback((domain: string) => {
    const clean = String(domain || "").trim().toLowerCase();
    if (!clean) return;
    setAllowedDomains((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
  }, []);

  const removeAllowedDomain = useCallback((domain: string) => {
    setAllowedDomains((prev) => prev.filter((item) => item !== domain));
  }, []);

  const inspectOutboundText = useCallback(async (rawText: string) => {
    let text = String(rawText || "");
    let replacementsCount = 0;
    for (const entry of dictionaryEntries) {
      if (entry.label && text.includes(entry.label)) {
        text = text.split(entry.label).join(entry.token);
        replacementsCount += 1;
      }
    }
    const nonlinearClausesDetected = /\*\*|\^|=>|<=|>=/.test(text) ? 1 : 0;
    setLastReport({
      replacementsCount,
      nonlinearClausesDetected,
      sanitizedText: text,
    });
  }, [dictionaryEntries]);

  const purgeImmediate = useCallback(() => {
    const count = dictionaryEntries.length;
    setLastPurge({ sessionId, clearedEntities: count });
    setDictionaryEntries([]);
    setActive(false);
    setSessionId(`VOL-PURGED-${Date.now().toString(36).toUpperCase()}`);
  }, [dictionaryEntries.length, sessionId]);

  return {
    active,
    sessionId,
    protectedEntities: dictionaryEntries.length,
    dryRun,
    setDryRun,
    allowedDomains,
    addAllowedDomain,
    removeAllowedDomain,
    dictionaryEntries,
    registerEntity,
    inspectOutboundText,
    lastReport,
    quarantineAlerts,
    lastPurge,
    purgeImmediate,
  };
}

export default useVolatileSession;