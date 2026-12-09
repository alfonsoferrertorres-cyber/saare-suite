import { VolatileExtensionSessionManager } from "./volatileSessionManager";

export interface FetchHookOptions {
  allowedDomains?: string[];
  sessionId?: string;
  extractSanitizableText?: (bodyText: string) => {
    text: string;
    apply: (sanitized: string) => string;
  } | null;
}

export function installVolatileFetchHook(
  manager: VolatileExtensionSessionManager,
  options: FetchHookOptions = {}
): () => void {
  const originalFetch = globalThis.fetch.bind(globalThis);

  const hookedFetch: typeof fetch = async (input, init) => {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof Request
          ? input.url
          : String(input);

    if (!manager.isDomainGoverned(urlStr)) {
      return originalFetch(input, init);
    }

    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    const isDryRun = headers.get("x-saare-dry-run") === "1";

    let finalInit: RequestInit | undefined = init ? { ...init, headers } : { headers };

    if (typeof init?.body === "string" && init.body.length > 0) {
      const target = options.extractSanitizableText
        ? options.extractSanitizableText(init.body)
        : {
            text: init.body,
            apply: (s: string) => s,
          };

      if (target) {
        const res = await manager.sanitizeOutboundText(target.text, options.sessionId);
        const rebuiltBody = target.apply(res.sanitizedBody);
        finalInit = { ...finalInit, body: rebuiltBody };

        if (isDryRun) {
          return new Response(
            JSON.stringify({
              dryRun: true,
              sessionId: res.sessionId,
              sanitizedBody: rebuiltBody,
              report: res.report,
              protectedEntities: res.protectedEntities,
            }),
            {
              status: 200,
              headers: {
                "Content-Type": "application/json; charset=utf-8",
                "X-Saare-Dry-Run": "1",
                "X-Saare-Storage": "ZERO_DISK_RAM_ONLY",
              },
            }
          );
        }
      }
    }

    const upstreamResponse = await originalFetch(input, finalInit);
    const wrapped = manager.wrapInboundStream(upstreamResponse.body, options.sessionId);
    if (!wrapped) {
      return upstreamResponse;
    }

    const respHeaders = new Headers(upstreamResponse.headers);
    respHeaders.set("X-Saare-Session-Id", wrapped.sessionId);
    respHeaders.set("X-Saare-Storage", "ZERO_DISK_RAM_ONLY");

    return new Response(wrapped.stream, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: respHeaders,
    });
  };

  globalThis.fetch = hookedFetch;

  const onUnload = () => {
    manager.purgeZeroFill();
  };
  globalThis.addEventListener?.("pagehide", onUnload);
  globalThis.addEventListener?.("beforeunload", onUnload);

  return () => {
    globalThis.fetch = originalFetch;
    globalThis.removeEventListener?.("pagehide", onUnload);
    globalThis.removeEventListener?.("beforeunload", onUnload);
  };
}