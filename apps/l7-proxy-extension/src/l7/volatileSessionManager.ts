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

  /**
   * Flujo de ida (Ex-Ante en RAM): higieniza el texto o cuerpo saliente antes de enviarlo.
   */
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

  /**
   * Flujo de vuelta (Streaming + Cuarentena antes de DOM):
   * Envuelve un ReadableStream de bytes (SSE/JSON/texto) y emite bytes ya rehidratados
   * y libres de imágenes/enlaces externos sospechosos.
   */
  public wrapInboundStream(
    upstreamBody: ReadableStream<Uint8Array> | null,
    sessionId?: string
  ): InboundStreamHandle | null {
    if (!upstreamBody) return null;
    const { vault } = this.ensureSession(sessionId);
    const gate = new StreamRehydratorGate(vault);
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = upstreamBody.getReader();
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              const decoded = decoder.decode(value, { stream: true });
              const safeText = gate.pushChunk(decoded);
              if (safeText) {
                controller.enqueue(encoder.encode(safeText));
              }
            }
          }
          const trailingDecoded = decoder.decode();
          if (trailingDecoded) {
            const safeTail = gate.pushChunk(trailingDecoded);
            if (safeTail) {
              controller.enqueue(encoder.encode(safeTail));
            }
          }
          const flushed = gate.flush();
          if (flushed) {
            controller.enqueue(encoder.encode(flushed));
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        } finally {
          reader.releaseLock();
        }
      },
      async cancel(reason) {
        await reader.cancel(reason).catch(() => {});
      },
    });

    return {
      sessionId: vault.sessionId,
      stream,
      getStats: () => gate.stats,
    };
  }

  /**
   * Purga determinista zero-fill (.fill(0)) y destrucción de la bóveda en RAM.
   */
  public purgeZeroFill(): PurgeSummary | null {
    if (!this.vault) return null;
    const summary = this.vault.purgeAndClose();
    this.vault = null;
    this.scanner = null;
    return summary;
  }
}