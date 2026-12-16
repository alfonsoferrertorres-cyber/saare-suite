import {
  VolatileExtensionSessionManager,
  type OutboundInterceptResult,
} from "./volatileSessionManager";

export interface OutboundAlertPayload {
  sessionId: string;
  url: string;
  tenantId?: string;
  decision: "ALLOW" | "DENY" | "SANITIZED" | "DRY_RUN";
  protectedEntities: number;
  encryptedTokensCount?: number;
  sanitizedPayloadHash?: string;
  alarm?: {
    triggered: boolean;
    severity?: string;
    iso42001_controls?: string[];
    rulesTriggered?: string[];
    findings?: unknown[];
  };
  timestamp: string;
}

export interface InstallVolatileFetchOptions {
  manager: VolatileExtensionSessionManager;
  tenantId?: string;
  apiKey?: string;
  controlPlaneBaseUrl?: string;
  dryRun?: boolean;
  sessionId?: string;
  encryptSensitive?: boolean;
  onAlert?: (alert: OutboundAlertPayload) => void;
  nativeFetch?: typeof fetch;
}

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== "undefined" && input instanceof Request) return input.url;
  return "";
}

async function sanitizeJsonStrings(
  value: unknown,
  sanitizeFn: (text: string) => Promise<OutboundInterceptResult>
): Promise<{
  value: unknown;
  totalProtected: number;
  totalEncrypted: number;
  anySanitized: boolean;
  lastHash: string;
}> {
  let totalProtected = 0;
  let totalEncrypted = 0;
  let anySanitized = false;
  let lastHash = "";

  async function walk(node: unknown): Promise<unknown> {
    if (typeof node === "string") {
      if (!node.trim()) return node;
      const res = await sanitizeFn(node);
      totalProtected += res.protectedEntities;
      totalEncrypted += res.encryptedTokensCount;
      if (res.sanitizedPayloadHash) lastHash = res.sanitizedPayloadHash;
      if (res.sanitizedBody !== node) {
        anySanitized = true;
        return res.sanitizedBody;
      }
      return node;
    }
    if (Array.isArray(node)) {
      const nextArr = [];
      for (const item of node) {
        nextArr.push(await walk(item));
      }
      return nextArr;
    }
    if (node && typeof node === "object") {
      const entries = Object.entries(node as Record<string, unknown>);
      const nextObj: Record<string, unknown> = {};
      for (const [k, v] of entries) {
        nextObj[k] = await walk(v);
      }
      return nextObj;
    }
    return node;
  }

  const nextValue = await walk(value);
  return {
    value: nextValue,
    totalProtected,
    totalEncrypted,
    anySanitized,
    lastHash,
  };
}

export function installVolatileFetchHook(options: InstallVolatileFetchOptions): () => void {
  const {
    manager,
    tenantId,
    apiKey,
    controlPlaneBaseUrl = "https://api.saare.es",
    dryRun = false,
    sessionId,
    encryptSensitive = true,
    onAlert,
    nativeFetch = globalThis.fetch?.bind(globalThis),
  } = options;

  if (typeof nativeFetch !== "function") {
    return () => {};
  }

  const routeSealToD1 = async (payload: {
    sessionId: string;
    sanitizedPayloadHash: string;
    protectedEntities: number;
  }) => {
    if (!tenantId || !payload.sanitizedPayloadHash) return;
    try {
      const base = String(controlPlaneBaseUrl || "https://api.saare.es").replace(/\/+$/, "");
      const sealUrl = `${base}/api/v1/audit/seal`;
      const headers = new Headers({
        "Content-Type": "application/json",
        "x-saare-tenant": tenantId,
      });
      if (apiKey) {
        headers.set("Authorization", `Bearer ${apiKey}`);
      }
      await nativeFetch(sealUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          tenant_id: tenantId,
          session_ephemeral_id: payload.sessionId,
          sanitized_payload_hash: payload.sanitizedPayloadHash,
          entities_shielded_count: payload.protectedEntities,
          exfiltration_blocks: payload.protectedEntities > 0 ? 1 : 0,
          timestamp_utc: new Date().toISOString(),
        }),
      });
    } catch {
      // No bloquear la petición principal si falla el envío del recibo
    }
  };

  const emitAlert = (payload: Omit<OutboundAlertPayload, "timestamp">) => {
    if (typeof onAlert !== "function") return;
    try {
      onAlert({
        ...payload,
        timestamp: new Date().toISOString(),
      });
    } catch {
      // No interrumpir el flujo de red si falla el callback de UI
    }
  };

  const hookedFetch: typeof fetch = async (input, init) => {
    const url = resolveRequestUrl(input);
    const governsUrl = !url || manager.isDomainGoverned(url);

    const nextInit: RequestInit = { ...(init || {}) };
    const headers = new Headers(nextInit.headers || undefined);

    if (tenantId && !headers.has("x-saare-tenant")) {
      headers.set("x-saare-tenant", tenantId);
    }
    if (dryRun && !headers.has("x-saare-dry-run")) {
      headers.set("x-saare-dry-run", "true");
    }

    if (governsUrl && typeof nextInit.body === "string" && nextInit.body.length > 0) {
      let bodyToSend = nextInit.body;
      let protectedCount = 0;
      let encryptedCount = 0;
      let wasSanitized = false;
      let payloadHash = "";

      const trimmed = bodyToSend.trim();
      const looksLikeJson =
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"));

      if (looksLikeJson) {
        try {
          const parsed = JSON.parse(bodyToSend);
          const jsonRes = await sanitizeJsonStrings(parsed, (txt) =>
            manager.sanitizeOutboundText(txt, sessionId, encryptSensitive)
          );
          protectedCount = jsonRes.totalProtected;
          encryptedCount = jsonRes.totalEncrypted;
          wasSanitized = jsonRes.anySanitized;
          payloadHash = jsonRes.lastHash || (await manager.computeSha256Hex(JSON.stringify(jsonRes.value)));
          if (wasSanitized) {
            bodyToSend = JSON.stringify(jsonRes.value);
          }
        } catch {
          const out = await manager.sanitizeOutboundText(bodyToSend, sessionId, encryptSensitive);
          protectedCount = out.protectedEntities;
          encryptedCount = out.encryptedTokensCount;
          wasSanitized = out.sanitizedBody !== bodyToSend;
          payloadHash = out.sanitizedPayloadHash;
          bodyToSend = out.sanitizedBody;
        }
      } else {
        const out = await manager.sanitizeOutboundText(bodyToSend, sessionId, encryptSensitive);
        protectedCount = out.protectedEntities;
        encryptedCount = out.encryptedTokensCount;
        wasSanitized = out.sanitizedBody !== bodyToSend;
        payloadHash = out.sanitizedPayloadHash;
        bodyToSend = out.sanitizedBody;
      }

      nextInit.body = bodyToSend;

      const meta = manager.getSessionMeta();
      const activeSessionId = meta.sessionId || sessionId || "ses_volatile_ram";

      if (wasSanitized || protectedCount > 0 || encryptedCount > 0 || dryRun) {
        void routeSealToD1({
          sessionId: activeSessionId,
          sanitizedPayloadHash: payloadHash,
          protectedEntities: Math.max(protectedCount, encryptedCount),
        });

        emitAlert({
          sessionId: activeSessionId,
          url,
          tenantId,
          decision: dryRun ? "DRY_RUN" : wasSanitized ? "SANITIZED" : "ALLOW",
          protectedEntities: Math.max(protectedCount, encryptedCount),
          encryptedTokensCount: encryptedCount,
          sanitizedPayloadHash: payloadHash,
          alarm: {
            triggered: wasSanitized || encryptedCount > 0,
            severity: wasSanitized || encryptedCount > 0 ? "MEDIUM" : "INFO",
            iso42001_controls: wasSanitized || encryptedCount > 0 ? ["A.6.2", "A.8.24"] : [],
            rulesTriggered:
              encryptedCount > 0
                ? ["RAM_OUTBOUND_ENCRYPTED_GCM"]
                : wasSanitized
                  ? ["RAM_OUTBOUND_SANITIZED"]
                  : [],
          },
        });
      }
    }

    nextInit.headers = headers;

    const response = await nativeFetch(input, nextInit);

    if (governsUrl && response.body) {
      const wrapped = manager.wrapInboundStream(response.body, sessionId);
      if (wrapped) {
        return new Response(wrapped.stream, {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
      }
    }

    return response;
  };

  globalThis.fetch = hookedFetch;

  return () => {
    if (globalThis.fetch === hookedFetch) {
      globalThis.fetch = nativeFetch;
    }
  };
}