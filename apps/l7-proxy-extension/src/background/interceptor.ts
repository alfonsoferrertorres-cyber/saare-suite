declare const chrome:
  | {
      tabs?: {
        onRemoved?: {
          addListener: (callback: (tabId: number) => void) => void;
        };
      };
    }
  | undefined;

/**
 * interceptor.ts
 * Interceptor Perimetral L7 en RAM Volátil para Chrome Manifest V3
 * Protocolo S.A.A.R.E. / MS3V — Frontera Zero-Disk
 */

import { VolatileExtensionSessionManager } from "./volatileSessionManager";
import { installVolatileFetchHook } from "./outboundFetch";

const CONTROL_PLANE_SEAL_URL =
  "https://saare-control-plane-prod.alfonsoferrertorres.workers.dev/v1/audit/seal";

interface TabShieldContext {
  tabId: number;
  sessionId: string;
  manager: VolatileExtensionSessionManager;
  detachFetch: () => void;
}

const TAB_SHIELDS = new Map<number, TabShieldContext>();

function createEphemeralSessionId(tabId: number): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `ses_t${tabId}_${hex}`;
}

async function computeSha256Hex(payloadText: string): Promise<string> {
  const encoded = new TextEncoder().encode(payloadText);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function emitBlindAuditSeal(
  sessionId: string,
  sanitizedText: string,
  protectedEntities: number
): Promise<void> {
  try {
    const sanitizedPayloadHash = await computeSha256Hex(sanitizedText);
    await fetch(CONTROL_PLANE_SEAL_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_ephemeral_id: sessionId,
        sanitized_payload_hash: sanitizedPayloadHash,
        entities_shielded_count: protectedEntities,
        timestamp_utc: new Date().toISOString(),
      }),
    });
  } catch {
    // No compromete el aislamiento en RAM
  }
}

export function getOrCreateTabShield(
  tabId: number,
  options: {
    tenantId?: string;
    allowedDomains?: string[];
    dryRun?: boolean;
  } = {}
): TabShieldContext {
  const existing = TAB_SHIELDS.get(tabId);
  if (existing) {
    return existing;
  }

  const sessionId = createEphemeralSessionId(tabId);
  const manager = new VolatileExtensionSessionManager(options.allowedDomains || []);
  manager.ensureSession(sessionId);

  const detachFetch = installVolatileFetchHook({
    manager,
    tenantId: options.tenantId,
    dryRun: options.dryRun,
    sessionId,
    onAlert: (alert) => {
      if (alert.protectedEntities > 0) {
        void emitBlindAuditSeal(
          sessionId,
          `${alert.sessionId}:${alert.url}:${alert.protectedEntities}`,
          alert.protectedEntities
        );
      }
    },
  });

  const ctx: TabShieldContext = {
    tabId,
    sessionId,
    manager,
    detachFetch,
  };

  TAB_SHIELDS.set(tabId, ctx);
  return ctx;
}

export function purgeTabShield(tabId: number): boolean {
  const ctx = TAB_SHIELDS.get(tabId);
  if (!ctx) return false;
  ctx.detachFetch();
  ctx.manager.purgeZeroFill();
  TAB_SHIELDS.delete(tabId);
  return true;
}

if (typeof chrome !== "undefined" && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((closedTabId) => {
    purgeTabShield(closedTabId);
  });
}