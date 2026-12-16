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
  encryptedTokensCount: number;
  sanitizedPayloadHash: string;
}

export interface InboundStreamHandle {
  sessionId: string;
  stream: ReadableStream<Uint8Array>;
  getStats: () => StreamGateStats;
}

export class VolatileExtensionSessionManager {
  private vault: VolatileSessionVault | null = null;
  private scanner: OutboundScanner | null = null;
  private aesKey: CryptoKey | null = null;
  private readonly allowedDomains: Set<string>;
  private readonly tokenToPlain = new Map<string, string>();
  private readonly plainToToken = new Map<string, string>();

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

  private async getOrCreateSessionAesKey(): Promise<CryptoKey> {
    if (this.aesKey) return this.aesKey;
    this.aesKey = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    return this.aesKey;
  }

  public async encryptValueInRam(secretValue: string): Promise<string> {
    const clean = String(secretValue ?? "");
    if (!clean) return clean;
    const existing = this.plainToToken.get(clean);
    if (existing) return existing;

    const key = await this.getOrCreateSessionAesKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(clean);
    const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);

    const ivHex = Array.from(iv, (b) => b.toString(16).padStart(2, "0")).join("");
    const ctHex = Array.from(new Uint8Array(cipherBuf), (b) =>
      b.toString(16).padStart(2, "0")
    ).join("");
    const token = `[SAARE_ENC_GCM:${ivHex}:${ctHex}]`;

    this.plainToToken.set(clean, token);
    this.tokenToPlain.set(token, clean);
    return token;
  }

  public async decryptTokenInRam(token: string): Promise<string | null> {
    const cached = this.tokenToPlain.get(token);
    if (cached !== undefined) return cached;

    const match = /^\[SAARE_ENC_GCM:([0-9a-fA-F]{24}):([0-9a-fA-F]+)\]$/.exec(
      String(token || "").trim()
    );
    if (!match || !this.aesKey) return null;

    try {
      const iv = new Uint8Array(match[1].match(/.{2}/g)!.map((h) => parseInt(h, 16)));
      const ct = new Uint8Array(match[2].match(/.{2}/g)!.map((h) => parseInt(h, 16)));
      const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, this.aesKey, ct);
      const decoded = new TextDecoder().decode(plainBuf);
      this.tokenToPlain.set(token, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  public async computeSha256Hex(text: string): Promise<string> {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text ?? "")));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  public ensureSession(sessionId?: string): {
    vault: VolatileSessionVault;
    scanner: OutboundScanner;
  } {
    const requestedId = typeof sessionId === "string" && sessionId.trim() ? sessionId.trim() : "";
    if (this.vault && requestedId && this.vault.sessionId !== requestedId) {
      this.purgeZeroFill();
    }
    if (!this.vault) {
      const v = requestedId ? new VolatileSessionVault(requestedId) : new VolatileSessionVault();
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

  private async encryptSensitiveMatchesInText(text: string): Promise<{
    text: string;
    encryptedCount: number;
  }> {
    const patterns = [
      /\b(\d{8}[-\s]?[A-Za-z]|[XYZxyz][-\s]?\d{7}[-\s]?[A-Za-z])\b/g,
      /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g,
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      /\b(?:\+34[\s-]?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/g,
      /\b(?:sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{25,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
    ];

    let out = String(text ?? "");
    let encryptedCount = 0;

    for (const rx of patterns) {
      const matches = Array.from(out.matchAll(rx));
      for (const m of matches) {
        const rawMatch = m[0];
        if (!rawMatch) continue;
        const encToken = await this.encryptValueInRam(rawMatch);
        out = out.split(rawMatch).join(encToken);
        encryptedCount += 1;
      }
    }

    return { text: out, encryptedCount };
  }

  public async sanitizeOutboundText(
    rawText: string,
    sessionId?: string,
    encryptSensitive = true
  ): Promise<OutboundInterceptResult> {
    const { vault, scanner } = this.ensureSession(sessionId);
    const report = await scanner.scanAndSanitize(rawText);

    let finalBody = report.sanitizedText;
    let encryptedTokensCount = 0;

    if (encryptSensitive) {
      const encRes = await this.encryptSensitiveMatchesInText(finalBody);
      finalBody = encRes.text;
      encryptedTokensCount = encRes.encryptedCount;
    }

    const sanitizedPayloadHash = await this.computeSha256Hex(finalBody);
    const protectedCount = Math.max(vault.protectedCount, encryptedTokensCount);

    return {
      sessionId: vault.sessionId,
      sanitizedBody: finalBody,
      report,
      protectedEntities: protectedCount,
      encryptedTokensCount,
      sanitizedPayloadHash,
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
    this.tokenToPlain.clear();
    this.plainToToken.clear();
    this.aesKey = null;

    if (!this.vault) return null;
    const summary = this.vault.purgeAndClose();
    this.vault = null;
    this.scanner = null;
    return summary;
  }
}