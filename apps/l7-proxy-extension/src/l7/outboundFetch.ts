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
  dryRun?: boolean;
  sessionId?: string;
  onAlert?: (alert: OutboundAlertPayload) => void;
  nativeFetch?: typeof fetch;
}

function resolveRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== "undefined" && input instanceof Request) return input.url;
  return "";
}

function sanitizeJsonStrings(
  value: unknown,
  sanitizeFn: (text: string) => Promise<OutboundInterceptResult>
): Promise<{ value: unknown; totalProtected: number; anySanitized: boolean }> {
  return (async () => {
    let totalProtected = 0;
    let anySanitized = false;

    async function walk(node: unknown): Promise<unknown> {
      if (typeof node === "string") {
        if (!node.trim()) return node;
        const res = await sanitizeFn(node);
        totalProtected += res.protectedEntities;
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
    return { value: nextValue, totalProtected, anySanitized };
  })();
}

export function installVolatileFetchHook(options: InstallVolatileFetchOptions): () => void {
  const {
    manager,
    tenantId,
    dryRun = false,
    sessionId,
    onAlert,
    nativeFetch = globalThis.fetch?.bind(globalThis),
  } = options;

  if (typeof nativeFetch !== "function") {
    return () => {};
  }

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
      let wasSanitized = false;

      const trimmed = bodyToSend.trim();
      const looksLikeJson =
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"));

      if (looksLikeJson) {
        try {
          const parsed = JSON.parse(bodyToSend);
          const jsonRes = await sanitizeJsonStrings(parsed, (txt) =>
            manager.sanitizeOutboundText(txt, sessionId)
          );
          protectedCount = jsonRes.totalProtected;
          wasSanitized = jsonRes.anySanitized;
          if (wasSanitized) {
            bodyToSend = JSON.stringify(jsonRes.value);
          }
        } catch {
          const out = await manager.sanitizeOutboundText(bodyToSend, sessionId);
          protectedCount = out.protectedEntities;
          wasSanitized = out.sanitizedBody !== bodyToSend;
          bodyToSend = out.sanitizedBody;
        }
      } else {
        const out = await manager.sanitizeOutboundText(bodyToSend, sessionId);
        protectedCount = out.protectedEntities;
        wasSanitized = out.sanitizedBody !== bodyToSend;
        bodyToSend = out.sanitizedBody;
      }

      nextInit.body = bodyToSend;

      const meta = manager.getSessionMeta();
      if (wasSanitized || protectedCount > 0 || dryRun) {
        emitAlert({
          sessionId: meta.sessionId || sessionId || "VOLATILE_RAM",
          url,
          tenantId,
          decision: dryRun ? "DRY_RUN" : wasSanitized ? "SANITIZED" : "ALLOW",
          protectedEntities: protectedCount,
          alarm: {
            triggered: wasSanitized,
            severity: wasSanitized ? "MEDIUM" : "INFO",
            iso42001_controls: wasSanitized ? ["A.6.2", "A.8.2"] : [],
            rulesTriggered: wasSanitized ? ["RAM_OUTBOUND_SANITIZED"] : [],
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