/**
 * vault.ts
 * Bóveda Volátil de Sesión en RAM (Zero-Disk) — Espejo Isomórfico TypeScript
 * Protocolo S.A.A.R.E. / MS3V
 */

const BPE_PREFIXES = ['XAL', 'VEX', 'KOR', 'ZUN', 'MIR', 'TAL', 'BOK', 'FEN', 'RUL', 'SYP'] as const;

export class SessionVault {
  private sessionSalt: Uint8Array<ArrayBuffer>;
  private scaleFactor: number;
  private epochShiftDays: number;
  private forwardMap = new Map<string, string>();
  private reverseMap = new Map<string, Uint8Array>();
  private unitMap = new Map<string, string>();
  private counter = 1;
  private unitCounter = 1;
  private knownEntities: string[] = [];
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();

  constructor(sensitiveEntities: string[] = []) {
    this.sessionSalt = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(this.sessionSalt);

    this.scaleFactor = Number((0.0137 + this.randomUnit() * (0.8943 - 0.0137)).toFixed(6));
    const randomWeeks = 50 + Math.floor(this.randomUnit() * 251);
    this.epochShiftDays = randomWeeks * 7;

    this.knownEntities = Array.from(new Set(sensitiveEntities.filter(Boolean))).sort(
      (a, b) => b.length - a.length
    );
  }

  private randomUnit(): number {
    const buf = new Uint32Array(new ArrayBuffer(4));
    crypto.getRandomValues(buf);
    return buf[0] / 0x100000000;
  }

  public getKnownEntities(): readonly string[] {
    return this.knownEntities;
  }

  public getScaleFactor(): number {
    return this.scaleFactor;
  }

  public getEpochShiftDays(): number {
    return this.epochShiftDays;
  }

  public registerEntity(entity: string): void {
    const clean = entity.trim();
    if (clean && !this.knownEntities.includes(clean)) {
      this.knownEntities.push(clean);
      this.knownEntities.sort((a, b) => b.length - a.length);
    }
  }

  private async hmacSha256Hex(value: string): Promise<string> {
    const key = await crypto.subtle.importKey(
      'raw',
      this.sessionSalt,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, this.encoder.encode(value));
    return Array.from(new Uint8Array(sig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  public async getOrCreateBpeToken(realValue: string): Promise<string> {
    const digest = await this.hmacSha256Hex(realValue);
    const existing = this.forwardMap.get(digest);
    if (existing) return existing;

    const prefixIdx = parseInt(digest.slice(0, 4), 16) % BPE_PREFIXES.length;
    const token = `${BPE_PREFIXES[prefixIdx]}-${String(this.counter).padStart(2, '0')}`;
    this.counter += 1;

    this.forwardMap.set(digest, token);
    this.reverseMap.set(token, this.encoder.encode(realValue));
    return token;
  }

  public resolveBpeToken(token: string): string | null {
    const raw = this.reverseMap.get(token);
    if (!raw) return null;
    return this.decoder.decode(raw);
  }

  public allReverseTokens(): Map<string, string> {
    const snapshot = new Map<string, string>();
    for (const [tok, buf] of this.reverseMap.entries()) {
      snapshot.set(tok, this.decoder.decode(buf));
    }
    return snapshot;
  }

  public getOrCreateUnitToken(unit: string): string {
    for (const [k, v] of this.unitMap.entries()) {
      if (v === unit) return k;
    }
    const uToken = `U${this.unitCounter}`;
    this.unitCounter += 1;
    this.unitMap.set(uToken, unit);
    return uToken;
  }

  public resolveUnitToken(uToken: string): string | null {
    return this.unitMap.get(uToken) ?? null;
  }

  public async computeBlindPayloadHash(sanitizedPayload: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', this.encoder.encode(sanitizedPayload));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  public purgeRam(): void {
    this.sessionSalt.fill(0);
    for (const buf of this.reverseMap.values()) {
      buf.fill(0);
    }
    this.reverseMap.clear();
    this.forwardMap.clear();
    this.unitMap.clear();
    this.knownEntities = [];
    this.scaleFactor = 0;
    this.epochShiftDays = 0;
  }
}
