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

import { SessionVault, OutboundScanner, StreamRehydratorGate } from '@saare/l7-core-ts';

interface TabShieldContext {
  sessionId: string;
  vault: SessionVault;
  scanner: OutboundScanner;
  gate: StreamRehydratorGate;
  entitiesShieldedTotal: number;
}

const TAB_VAULTS = new Map<number, TabShieldContext>();

const CONTROL_PLANE_SEAL_URL =
  'https://saare-control-plane-prod.alfonsoferrertorres.workers.dev/v1/audit/seal';

function createEphemeralSessionId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `ses_${hex}`;
}

export function getOrCreateTabShield(
  tabId: number,
  initialEntities: string[] = [],
  allowedDomains: string[] = ['boe.es']
): TabShieldContext {
  let ctx = TAB_VAULTS.get(tabId);
  if (!ctx) {
    const vault = new SessionVault(initialEntities);
    ctx = {
      sessionId: createEphemeralSessionId(),
      vault,
      scanner: new OutboundScanner(vault),
      gate: new StreamRehydratorGate(vault, allowedDomains),
      entitiesShieldedTotal: 0
    };
    TAB_VAULTS.set(tabId, ctx);
  }
  return ctx;
}

export function purgeTabShield(tabId: number): boolean {
  const ctx = TAB_VAULTS.get(tabId);
  if (!ctx) return false;
  ctx.vault.purgeRam();
  TAB_VAULTS.delete(tabId);
  return true;
}

async function emitAuditSealReceipt(
  ctx: TabShieldContext,
  sanitizedPayload: string,
  stepShieldedCount: number
): Promise<void> {
  try {
    const sanitizedHash = await ctx.vault.computeBlindPayloadHash(sanitizedPayload);
    await fetch(CONTROL_PLANE_SEAL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_ephemeral_id: ctx.sessionId,
        sanitized_payload_hash: sanitizedHash,
        entities_shielded_count: stepShieldedCount,
        exfiltration_blocks: ctx.gate.exfiltrationBlocks,
        timestamp_utc: new Date().toISOString()
      })
    });
  } catch {
    // No compromete el aislamiento en RAM
  }
}

export async function shieldedLlmFetch(
  tabId: number,
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const ctx = getOrCreateTabShield(tabId);

  if (!init || !init.body || typeof init.body !== 'string') {
    return fetch(input, init);
  }

  let parsedBody: Record<string, unknown>;
  try {
    parsedBody = JSON.parse(init.body);
  } catch {
    return fetch(input, init);
  }

  let stepShielded = 0;
  const sanitizedTextsForSeal: string[] = [];

  if (Array.isArray(parsedBody.messages)) {
    for (const msg of parsedBody.messages) {
      if (msg && typeof msg === 'object' && typeof (msg as { content?: unknown }).content === 'string') {
        const original = (msg as { content: string }).content;
        const result = await ctx.scanner.sanitizeOutboundWithStats(original);
        (msg as { content: string }).content = result.sanitizedText;
        stepShielded += result.entitiesShieldedCount;
        sanitizedTextsForSeal.push(result.sanitizedText);
      }
    }
  }

  ctx.entitiesShieldedTotal += stepShielded;
  const serializedBlindPayload = JSON.stringify(parsedBody);

  void emitAuditSealReceipt(
    ctx,
    sanitizedTextsForSeal.join('\n') || serializedBlindPayload,
    stepShielded
  );

  const upstreamResponse = await fetch(input, {
    ...init,
    body: serializedBlindPayload
  });

  if (!upstreamResponse.body) {
    return upstreamResponse;
  }

  const contentType = upstreamResponse.headers.get('content-type') ?? '';

  if (contentType.includes('text/event-stream')) {
    const rehydratedStream = upstreamResponse.body
      .pipeThrough(new TextDecoderStream())
      .pipeThrough(ctx.gate.createTransformStream())
      .pipeThrough(new TextEncoderStream());

    return new Response(rehydratedStream, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: upstreamResponse.headers
    });
  }

  const rawResponseText = await upstreamResponse.text();
  const rehydratedText = Array.from(ctx.gate.processChunks([rawResponseText])).join('');

  return new Response(rehydratedText, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: upstreamResponse.headers
  });
}

if (typeof chrome !== 'undefined' && chrome.tabs?.onRemoved) {
  chrome.tabs.onRemoved.addListener((closedTabId) => {
    purgeTabShield(closedTabId);
  });
}
