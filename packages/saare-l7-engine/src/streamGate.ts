import { VolatileSessionVault } from "./vault";

export const MAX_SLIDING_WINDOW_CHARS = 22;
export const MAX_QUARANTINE_CHARS = 512;

export const BLOCKED_IMAGE_PLACEHOLDER = "[IMAGEN_EXTERNA_BLOQUEADA_POR_SEGURIDAD]";
export const BLOCKED_LINK_PLACEHOLDER = "[ENLACE_EXTERNO_BLOQUEADO_POR_SEGURIDAD]";

export interface StreamGateStats {
  chunksProcessed: number;
  tokensRehydrated: number;
  quantitiesRehydrated: number;
  datesRehydrated: number;
  quarantineTriggers: number;
  blockedItems: string[];
}

export class StreamRehydratorGate {
  private readonly vault: VolatileSessionVault;
  private readonly maxWindowChars: number;
  private readonly maxQuarantineChars: number;

  private buffer = "";
  private quarantined = false;
  private quarantineKind: "IMAGE" | "LINK" | null = null;
  private quarantineBuf = "";

  public readonly stats: StreamGateStats = {
    chunksProcessed: 0,
    tokensRehydrated: 0,
    quantitiesRehydrated: 0,
    datesRehydrated: 0,
    quarantineTriggers: 0,
    blockedItems: [],
  };

  private static readonly OPAQUE_TOKEN_RE = /\b[A-Z]{3}-\d{2}\b/g;
  private static readonly SCALED_QTY_RE = /~([-+]?\d+(?:[.,]\d+)?)~\s*(U\d+)\b/g;
  private static readonly DATE_RE = /\b(?:0[1-9]|[12]\d|3[01])\/(?:0[1-9]|1[0-2])\/\d{4}\b/g;
  private static readonly SUSPICIOUS_URL_RE =
    /(?:https?:\/\/[^\s)\]]*\?[^\s)\]]*(?:leak|exfil|token|key|secret|auth|session|cmd|b64|data)=|data:text\/html|javascript:)/i;
  private static readonly EXTERNAL_MD_LINK_RE = /\]\s*\(\s*https?:\/\//i;

  constructor(
    vault: VolatileSessionVault,
    maxWindowChars = MAX_SLIDING_WINDOW_CHARS,
    maxQuarantineChars = MAX_QUARANTINE_CHARS
  ) {
    this.vault = vault;
    this.maxWindowChars = Math.max(12, Math.min(Math.floor(maxWindowChars), MAX_SLIDING_WINDOW_CHARS));
    this.maxQuarantineChars = Math.max(64, Math.min(Math.floor(maxQuarantineChars), MAX_QUARANTINE_CHARS));
  }

  private rehydrateSegment(segment: string): string {
    if (!segment) return "";

    let out = segment.replace(StreamRehydratorGate.OPAQUE_TOKEN_RE, (tok) => {
      const restored = this.vault.rehydrateToken(tok);
      if (restored !== null) {
        this.stats.tokensRehydrated += 1;
        return restored;
      }
      return tok;
    });

    out = out.replace(StreamRehydratorGate.SCALED_QTY_RE, (full, rawNum, unitCode) => {
      const restored = this.vault.rehydrateScaledQuantity(rawNum, unitCode);
      if (restored !== null) {
        this.stats.quantitiesRehydrated += 1;
        return restored;
      }
      return full;
    });

    out = out.replace(StreamRehydratorGate.DATE_RE, (dtStr) => {
      const restored = this.vault.rehydrateShiftedDate(dtStr);
      if (restored !== null) {
        this.stats.datesRehydrated += 1;
        return restored;
      }
      return dtStr;
    });

    return out;
  }

  private evaluateQuarantine(forceFlush = false): [string | null, boolean] {
    const qbuf = this.quarantineBuf;
    const kind = this.quarantineKind ?? "LINK";
    const closeIdx = qbuf.indexOf(")");

    if (closeIdx !== -1) {
      const candidate = qbuf.slice(0, closeIdx + 1);
      const remainder = qbuf.slice(closeIdx + 1);
      const isMalicious =
        kind === "IMAGE" ||
        StreamRehydratorGate.SUSPICIOUS_URL_RE.test(candidate) ||
        StreamRehydratorGate.EXTERNAL_MD_LINK_RE.test(candidate);

      this.quarantined = false;
      this.quarantineKind = null;
      this.quarantineBuf = "";

      if (isMalicious) {
        this.stats.quarantineTriggers += 1;
        this.stats.blockedItems.push(`${kind}:${candidate.slice(0, 120)}`);
        const placeholder = kind === "IMAGE" ? BLOCKED_IMAGE_PLACEHOLDER : BLOCKED_LINK_PLACEHOLDER;
        return [placeholder + this.rehydrateSegment(remainder), false];
      }

      return [this.rehydrateSegment(candidate + remainder), false];
    }

    if (qbuf.length >= this.maxQuarantineChars || forceFlush) {
      this.stats.quarantineTriggers += 1;
      this.stats.blockedItems.push(`${kind}_TRUNCATED:${qbuf.slice(0, 120)}`);
      this.quarantined = false;
      this.quarantineKind = null;
      this.quarantineBuf = "";
      const placeholder = kind === "IMAGE" ? BLOCKED_IMAGE_PLACEHOLDER : BLOCKED_LINK_PLACEHOLDER;
      return [placeholder, false];
    }

    return [null, true];
  }

  private findQuarantineTrigger(text: string): [number, "IMAGE" | "LINK" | null] {
    const imgIdx = text.indexOf("![");
    const lnkIdx = text.indexOf("[");
    if (imgIdx !== -1 && (lnkIdx === -1 || imgIdx <= lnkIdx)) {
      return [imgIdx, "IMAGE"];
    }
    if (lnkIdx !== -1) {
      return [lnkIdx, "LINK"];
    }
    return [-1, null];
  }

  private safeSplitPoint(text: string): number {
    if (text.length <= this.maxWindowChars) return 0;
    const tailLen = Math.min(text.length, this.maxWindowChars);
    const tail = text.slice(-tailLen);

    const bestRel = Math.max(tail.lastIndexOf("~"), tail.lastIndexOf("["), tail.lastIndexOf("!"));
    if (bestRel !== -1) {
      const holdLen = tail.length - bestRel;
      if (holdLen <= this.maxWindowChars) {
        return text.length - holdLen;
      }
    }
    return text.length - this.maxWindowChars;
  }

  public pushChunk(chunk: string): string {
    if (!chunk) return "";
    this.stats.chunksProcessed += 1;
    const emitted: string[] = [];

    if (this.quarantined) {
      this.quarantineBuf += chunk;
      const [out, stillQ] = this.evaluateQuarantine(false);
      if (out !== null) emitted.push(out);
      if (stillQ) return emitted.join("");
    }

    this.buffer += chunk;

    while (this.buffer.length > 0) {
      const [trigIdx, trigKind] = this.findQuarantineTrigger(this.buffer);
      if (trigIdx !== -1 && trigKind !== null) {
        if (trigIdx > 0) {
          emitted.push(this.rehydrateSegment(this.buffer.slice(0, trigIdx)));
        }
        this.quarantined = true;
        this.quarantineKind = trigKind;
        this.quarantineBuf = this.buffer.slice(trigIdx);
        this.buffer = "";

        const [out, stillQ] = this.evaluateQuarantine(false);
        if (out !== null) emitted.push(out);
        if (stillQ) break;
        continue;
      }

      const splitIdx = this.safeSplitPoint(this.buffer);
      if (splitIdx <= 0) break;

      const ready = this.buffer.slice(0, splitIdx);
      this.buffer = this.buffer.slice(splitIdx);
      emitted.push(this.rehydrateSegment(ready));
    }

    return emitted.join("");
  }

  public flush(): string {
    const emitted: string[] = [];
    if (this.quarantined && this.quarantineBuf.length > 0) {
      const [out] = this.evaluateQuarantine(true);
      if (out) emitted.push(out);
    }
    if (this.buffer.length > 0) {
      emitted.push(this.rehydrateSegment(this.buffer));
      this.buffer = "";
    }
    return emitted.join("");
  }

  public feedAll(chunks: Iterable<string>): string {
    const out: string[] = [];
    for (const c of chunks) {
      const piece = this.pushChunk(c);
      if (piece) out.push(piece);
    }
    const tail = this.flush();
    if (tail) out.push(tail);
    return out.join("");
  }
}