export interface PurgeSummary {
  sessionId: string;
  purged: boolean;
  zeroFill: boolean;
  clearedEntities: number;
}

export class VolatileSessionVault {
  public readonly sessionId: string;
  public readonly createdAtUtc: string;

  private closed = false;
  private saltBytes: Uint8Array;
  private scaleFactor: number;
  private dateShiftDays: number;

  private readonly forwardMap = new Map<string, string>();
  private readonly reverseMap = new Map<string, [string, string]>();
  private readonly unitMap = new Map<string, string>();
  private readonly reverseUnitMap = new Map<string, string>();
  private readonly usedTokens = new Set<string>();

  constructor(sessionId?: string) {
    this.sessionId = sessionId?.trim() || `ses_${this.randomHex(8)}`;
    this.createdAtUtc = new Date().toISOString();

    this.saltBytes = this.randomBytes(32);
    this.scaleFactor = this.generateNonIntegerScale();
    this.dateShiftDays = this.generateWeekShiftDays();
  }

  private randomBytes(length: number): Uint8Array {
    const out = new Uint8Array(length);
    if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
      globalThis.crypto.getRandomValues(out);
      return out;
    }
    throw new Error("Web Crypto getRandomValues no disponible en el entorno.");
  }

  private randomHex(byteLen: number): string {
    const b = this.randomBytes(byteLen);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }

  private randomUint32(): number {
    const buf = this.randomBytes(4);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    return view.getUint32(0, false);
  }

  private generateNonIntegerScale(): number {
    while (true) {
      const u32 = this.randomUint32();
      const factor = Number((0.35 + (u32 / 0xffffffff) * 2.4).toFixed(6));
      if (Math.abs(factor - Math.round(factor)) > 0.05 && factor > 0.1) {
        return factor;
      }
    }
  }

  private generateWeekShiftDays(): number {
    const weeks = (this.randomUint32() % 25) + 1;
    return weeks * 7;
  }

  private ensureOpen(): void {
    if (this.closed) {
      throw new Error(`La bóveda de sesión '${this.sessionId}' ya fue purgada.`);
    }
  }

  private async hmacSha256Bytes(message: string): Promise<Uint8Array> {
    const enc = new TextEncoder();
    const saltBuffer = new Uint8Array(this.saltBytes.byteLength);
    saltBuffer.set(this.saltBytes);
    const key = await globalThis.crypto.subtle.importKey(
      "raw",
      saltBuffer,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sig = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(message));
    return new Uint8Array(sig);
  }

  private async tokenCandidate(category: string, realValue: string, attempt: number): Promise<string> {
    const digest = await this.hmacSha256Bytes(`${category}|${attempt}|${realValue}`);
    const c0 = String.fromCharCode(65 + (digest[0] % 26));
    const c1 = String.fromCharCode(65 + (digest[1] % 26));
    const c2 = String.fromCharCode(65 + (digest[2] % 26));
    const digits = String(digest[3] % 100).padStart(2, "0");
    return `${c0}${c1}${c2}-${digits}`;
  }

  public async tokenizeEntity(realValue: string, category = "ENT"): Promise<string> {
    this.ensureOpen();
    const normCat = category.trim().toUpperCase() || "ENT";
    const normVal = realValue.trim();
    const fwdKey = `${normCat}::${normVal}`;

    const cached = this.forwardMap.get(fwdKey);
    if (cached) return cached;

    let attempt = 0;
    while (true) {
      const candidate = await this.tokenCandidate(normCat, normVal, attempt);
      const existing = this.reverseMap.get(candidate);
      if (!existing || (existing[0] === normCat && existing[1] === normVal)) {
        this.forwardMap.set(fwdKey, candidate);
        this.reverseMap.set(candidate, [normCat, normVal]);
        this.usedTokens.add(candidate);
        return candidate;
      }
      attempt += 1;
    }
  }

  public tokenizeUnit(unitSymbol: string): string {
    this.ensureOpen();
    const clean = unitSymbol.trim();
    const existing = this.unitMap.get(clean);
    if (existing) return existing;
    const code = `U${this.unitMap.size + 1}`;
    this.unitMap.set(clean, code);
    this.reverseUnitMap.set(code, clean);
    return code;
  }

  public scaleLinearValue(realNumber: number, unitSymbol: string): string {
    this.ensureOpen();
    const scaled = Number((realNumber * this.scaleFactor).toFixed(4));
    const unitCode = this.tokenizeUnit(unitSymbol);
    this.reverseMap.set(`__NUM__:${unitCode}:${scaled}`, [`NUM:${unitCode}`, `${realNumber}|${unitSymbol}`]);
    return `~${scaled}~ ${unitCode}`;
  }

  public shiftDateDdMmYyyy(dateStr: string): string {
    this.ensureOpen();
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dateStr.trim());
    if (!m) return dateStr;
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    const year = Number(m[3]);
    const utcDate = new Date(Date.UTC(year, month, day));
    if (
      utcDate.getUTCFullYear() !== year ||
      utcDate.getUTCMonth() !== month ||
      utcDate.getUTCDate() !== day
    ) {
      return dateStr;
    }
    const shifted = new Date(utcDate.getTime() - this.dateShiftDays * 86_400_000);
    const out = `${String(shifted.getUTCDate()).padStart(2, "0")}/${String(
      shifted.getUTCMonth() + 1
    ).padStart(2, "0")}/${shifted.getUTCFullYear()}`;
    this.reverseMap.set(`__DATE__:${out}`, ["DATE", dateStr.trim()]);
    return out;
  }

  public rehydrateToken(token: string): string | null {
    if (this.closed) return null;
    const entry = this.reverseMap.get(token);
    return entry ? entry[1] : null;
  }

  public rehydrateScaledQuantity(scaledNumStr: string, unitCode: string): string | null {
    if (this.closed) return null;
    const scaledVal = Number(scaledNumStr.replace(",", "."));
    if (!Number.isFinite(scaledVal) || Math.abs(this.scaleFactor) < 1e-12) return null;
    const realUnit = this.reverseUnitMap.get(unitCode);
    if (!realUnit) return null;
    const orig = Number((scaledVal / this.scaleFactor).toFixed(4));
    const numFmt =
      Math.abs(orig - Math.round(orig)) < 1e-6 ? String(Math.round(orig)) : String(Number(orig.toPrecision(10)));
    return `${numFmt} ${realUnit}`;
  }

  public rehydrateShiftedDate(shiftedDateStr: string): string | null {
    if (this.closed) return null;
    const cached = this.reverseMap.get(`__DATE__:${shiftedDateStr.trim()}`);
    if (cached) return cached[1];
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(shiftedDateStr.trim());
    if (!m) return null;
    const dt = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
    const restored = new Date(dt.getTime() + this.dateShiftDays * 86_400_000);
    return `${String(restored.getUTCDate()).padStart(2, "0")}/${String(
      restored.getUTCMonth() + 1
    ).padStart(2, "0")}/${restored.getUTCFullYear()}`;
  }

  public get protectedCount(): number {
    return this.forwardMap.size;
  }

  public purgeAndClose(): PurgeSummary {
    const count = this.protectedCount;
    this.saltBytes.fill(0);
    this.scaleFactor = 1;
    this.dateShiftDays = 0;

    this.forwardMap.clear();
    this.reverseMap.clear();
    this.unitMap.clear();
    this.reverseUnitMap.clear();
    this.usedTokens.clear();
    this.closed = true;

    return {
      sessionId: this.sessionId,
      purged: true,
      zeroFill: true,
      clearedEntities: count,
    };
  }
}