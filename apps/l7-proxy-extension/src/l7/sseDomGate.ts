export interface BlockedNoticePayload {
  reason: string;
  marker?: string;
  decision: "DENY" | "BLOCK" | "REDACTED";
  alarm: {
    triggered: boolean;
    severity: "HIGH" | "MEDIUM" | "INFO";
    iso42001_controls: string[];
    rulesTriggered: string[];
  };
  timestamp: string;
}

export interface SafeDomWriteOptions {
  blockedMessage?: string;
  onBlockedNotice?: (notice: BlockedNoticePayload) => void;
}

const DEFAULT_BLOCK_MARKERS = [
  "[[SAARE_BLOCKED",
  "[SAARE_BLOCKED]",
  "[BLOCKED_BY_SAARE]",
  "[[SAARE_DENY",
  "FAIL_CLOSED_BLOCKED",
];

export function detectBlockedPlaceholder(
  text: string,
  extraMarkers: string[] = []
): { blocked: boolean; marker: string } {
  const content = String(text || "");
  if (!content) return { blocked: false, marker: "" };

  const upper = content.toUpperCase();
  const markers = [...DEFAULT_BLOCK_MARKERS, ...extraMarkers].filter(Boolean);

  for (const m of markers) {
    if (upper.includes(String(m).toUpperCase())) {
      return { blocked: true, marker: String(m) };
    }
  }

  return { blocked: false, marker: "" };
}

export function appendSafeTextToElement(
  container: Element | null | undefined,
  rawText: string,
  options: SafeDomWriteOptions = {}
): { written: boolean; blocked: boolean; marker: string } {
  if (!container || typeof document === "undefined") {
    return { written: false, blocked: false, marker: "" };
  }

  const text = String(rawText ?? "");
  const detection = detectBlockedPlaceholder(text);

  if (detection.blocked) {
    const notice: BlockedNoticePayload = {
      reason:
        options.blockedMessage ||
        `Contenido bloqueado por política S.A.A.R.E. (${detection.marker})`,
      marker: detection.marker,
      decision: "BLOCK",
      alarm: {
        triggered: true,
        severity: "HIGH",
        iso42001_controls: ["A.6.2", "A.9.4"],
        rulesTriggered: ["DOM_BLOCKED_PLACEHOLDER_DETECTED"],
      },
      timestamp: new Date().toISOString(),
    };

    if (typeof options.onBlockedNotice === "function") {
      try {
        options.onBlockedNotice(notice);
      } catch {
        // Ignorar fallo del callback externo
      }
    }

    container.textContent = "";
    container.appendChild(document.createTextNode(notice.reason));
    return { written: true, blocked: true, marker: detection.marker };
  }

  const fragment = document.createDocumentFragment();
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  lines.forEach((line, idx) => {
    if (idx > 0) {
      fragment.appendChild(document.createElement("br"));
    }
    fragment.appendChild(document.createTextNode(line));
  });

  container.appendChild(fragment);
  return { written: true, blocked: false, marker: "" };
}

export function replaceSafeTextInElement(
  container: Element | null | undefined,
  rawText: string,
  options: SafeDomWriteOptions = {}
): { written: boolean; blocked: boolean; marker: string } {
  if (!container) {
    return { written: false, blocked: false, marker: "" };
  }
  container.textContent = "";
  return appendSafeTextToElement(container, rawText, options);
}