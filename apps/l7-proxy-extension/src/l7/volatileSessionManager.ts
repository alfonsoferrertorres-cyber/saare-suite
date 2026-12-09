import {
  OutboundScanner,
  StreamRehydratorGate,
  VolatileSessionVault,
  type PurgeSummary,
  type ScanReport,
  type StreamGateStats,
} from "../../../packages/saare-l7-engine/src";

export interface OutboundInterceptResult {
  sessionId: string;
  sanitizedBody: string;
  report: ScanReport;
  protectedEntities: number;
}

export interface InboundStreamHandle {
  sessionId: string;
  stream: ReadableStream<Uint8Array>;
  getStats: () => StreamGateStats;
}

export class VolatileExtensionSessionManager {
  private vault: VolatileSessionVault | null = null;
  private scanner: OutboundScanner | null = null;
  private readonly allowedDomains: Set<string>;

  constructor(allowedDomains: string[] = []) {
    this.allowedDomains = new Set(
      allowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean)
    );
  }

  public isDomainGoverned(urlStr: string): boolean {
    if (this.allowedDomains.size === 0) return true;
    try {
      const host = new URL(urlStr).hostname.toLowerCase();
      for (const domain of this.allowedDomains) {
        if (host === domain || host.endsWith(`.${domain}`)) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  public ensureSession(sessionId?: string): {
    vault: VolatileSessionVault;
    scanner: OutboundScanner;
  } {
    if (!this.vault) {
      const v = new VolatileSessionVault(sessionId);
      this.vault = v;
      this.scanner = new OutboundScanner(v);
    }
    return {
      vault: this.vault,
      scanner: this.scanner!,
    };
  }

  public getSessionMeta(): {
    active: boolean;
    sessionId: string | null;
    protectedEntities: number;
  } {
    if (!this.vault) {
      return { active: false, sessionId: null, protectedEntities: 0 };
    }
    return {
      active: true,
      sessionId: this.vault.sessionId,
      protectedEntities: this.vault.protectedCount,
    };
  }

  public async sanitizeOutboundText(
    rawText: string,
    sessionId?: string
  ): Promise<OutboundInterceptResult> {
    const { vault, scanner } = this.ensureSession(sessionId);
    const report = await scanner.scanAndSanitize(rawText);
    return {
      sessionId: vault.sessionId,
      sanitizedBody: report.sanitizedText,
      report,
      protectedEntities: vault.protectedCount,
    };
  }

  public wrapInboundStream(
    upstreamBody: ReadableStream<Uint8Array> | null,
    sessionId?: string
  ): InboundStreamHandle | null {
    if (!upstreamBody) return null;
    const { vault } = this.ensureSession(sessionId);
    const gate = new StreamRehydratorGate(vault);
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let closed = false;
    let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = upstreamBody.getReader();
        activeReader = reader;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              const decoded = decoder.decode(value, { stream: true });
              const safeText = gate.pushChunk(decoded);
              if (safeText && !closed) {
                controller.enqueue(encoder.encode(safeText));
              }
            }
          }
          const trailingDecoded = decoder.decode();
          if (trailingDecoded) {
            const safeTail = gate.pushChunk(trailingDecoded);
            if (safeTail && !closed) {
              controller.enqueue(encoder.encode(safeTail));
            }
          }
          const flushed = gate.flush();
          if (flushed && !closed) {
            controller.enqueue(encoder.encode(flushed));
          }
          if (!closed) {
            closed = true;
            controller.close();
          }
        } catch (err) {
          if (!closed) {
            closed = true;
            controller.error(err);
          }
        } finally {
          activeReader = null;
          reader.releaseLock();
        }
      },
      async cancel(reason) {
        closed = true;
        if (activeReader) {
          await activeReader.cancel(reason).catch(() => {});
        } else {
          await upstreamBody.cancel(reason).catch(() => {});
        }
      },
    });

    return {
      sessionId: vault.sessionId,
      stream,
      getStats: () => gate.stats,
    };
  }

  public purgeZeroFill(): PurgeSummary | null {
    if (!this.vault) return null;
    const summary = this.vault.purgeAndClose();
    this.vault = null;
    this.scanner = null;
    return summary;
  }
}