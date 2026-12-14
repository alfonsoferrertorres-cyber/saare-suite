/**
 * scanner.ts
 * Escáner Léxico Determinista Ex-Ante (O(n)) — Espejo Isomórfico TypeScript
 * Protocolo S.A.A.R.E. / MS3V
 */

import { SessionVault } from './vault';

const UNIT_WHITELIST = new Set([
  '€', '$', 'usd', 'eur', 'kw', 'mw', 'w', 'v', 'kv',
  'a', 'ma', 'hz', 'khz', 'mhz', 'kg', 'g', 'm', 'km', 'ohm', 'ω'
]);

const STRUCTURAL_PREFIXES = new Set([
  'art', 'art.', 'artículo', 'articulo', 'capítulo', 'capitulo',
  'iso', 'une', 'iec', 'fase', 'paso', 'versión', 'version',
  'v', 'n.º', 'num', 'ref', 'ref.', 'patente', 'anexo'
]);

const NONLINEAR_OPERATORS = [
  '^', '**', '²', '³', 'sqrt', 'log', 'ln', 'sin', 'cos', 'tan', 'exp'
];

const DATE_PATTERN = /\b(\d{2})\/(\d{2})\/(\d{4})\b/g;
const NUM_UNIT_PATTERN = /(^|[^\w])(\d+(?:[.,]\d+)?)(?:\s*([a-zA-Z€$%‰ωΩ]+))?/g;

export interface SanitizeResult {
  sanitizedText: string;
  entitiesShieldedCount: number;
}

export class OutboundScanner {
  private vault: SessionVault;

  constructor(vault: SessionVault) {
    this.vault = vault;
  }

  private isNonlinearClause(text: string, spanStart: number, spanEnd: number): boolean {
    const clauseStart =
      Math.max(
        text.lastIndexOf('.', spanStart),
        text.lastIndexOf(';', spanStart),
        text.lastIndexOf('\n', spanStart)
      ) + 1;

    const candidates = [text.indexOf('.', spanEnd), text.indexOf(';', spanEnd)].filter(
      (idx) => idx !== -1
    );
    const clauseEnd = candidates.length > 0 ? Math.min(...candidates) : text.length;
    const clause = text.slice(clauseStart, clauseEnd).toLowerCase();

    return NONLINEAR_OPERATORS.some((op) => clause.includes(op));
  }

  private parseNumber(numStr: string): number {
    if (numStr.includes('.') && numStr.includes(',')) {
      return Number(numStr.replace(/\./g, '').replace(',', '.'));
    }
    return Number(numStr.replace(',', '.'));
  }

  private shiftDateString(dateStr: string): string {
    const parts = dateStr.split('/');
    if (parts.length !== 3) return dateStr;
    const day = Number(parts[0]);
    const month = Number(parts[1]) - 1;
    const year = Number(parts[2]);

    const dt = new Date(Date.UTC(year, month, day));
    if (
      dt.getUTCFullYear() !== year ||
      dt.getUTCMonth() !== month ||
      dt.getUTCDate() !== day
    ) {
      return dateStr;
    }

    dt.setUTCDate(dt.getUTCDate() - this.vault.getEpochShiftDays());
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = String(dt.getUTCFullYear()).padStart(4, '0');
    return `${dd}/${mm}/${yyyy}`;
  }

  public async sanitizeOutboundWithStats(prompt: string): Promise<SanitizeResult> {
    let sanitized = prompt;
    let shieldedCount = 0;

    for (const entity of this.vault.getKnownEntities()) {
      if (sanitized.includes(entity)) {
        const token = await this.vault.getOrCreateBpeToken(entity);
        const parts = sanitized.split(entity);
        shieldedCount += parts.length - 1;
        sanitized = parts.join(token);
      }
    }

    sanitized = sanitized.replace(DATE_PATTERN, (match) => {
      const shifted = this.shiftDateString(match);
      if (shifted !== match) shieldedCount += 1;
      return shifted;
    });

    const matches = Array.from(sanitized.matchAll(NUM_UNIT_PATTERN));
    let output = '';
    let lastIndex = 0;

    for (const m of matches) {
      const fullMatch = m[0];
      const leadingBoundary = m[1] ?? '';
      const numStr = m[2];
      const unitStr = m[3] ?? '';
      const matchIndex = m.index ?? 0;

      const tokenStart = matchIndex + leadingBoundary.length;
      const tokenEnd = matchIndex + fullMatch.length;
      const rawToken = fullMatch.slice(leadingBoundary.length);

      output += sanitized.slice(lastIndex, tokenStart);
      lastIndex = tokenEnd;

      const leftWindow = sanitized
        .slice(Math.max(0, tokenStart - 18), tokenStart)
        .toLowerCase()
        .trim()
        .split(/\s+/);
      const prevWord = leftWindow[leftWindow.length - 1] ?? '';

      if (STRUCTURAL_PREFIXES.has(prevWord)) {
        output += rawToken;
        continue;
      }

      if (unitStr === '%' || unitStr === '‰' || unitStr === 'ppm') {
        output += rawToken;
        continue;
      }

      const val = this.parseNumber(numStr);

      if (this.isNonlinearClause(sanitized, tokenStart, tokenEnd)) {
        const symToken = await this.vault.getOrCreateBpeToken(rawToken);
        shieldedCount += 1;
        output += symToken;
        continue;
      }

      if (unitStr && UNIT_WHITELIST.has(unitStr.toLowerCase())) {
        const scaledVal = Number((val * this.vault.getScaleFactor()).toFixed(4));
        const uToken = this.vault.getOrCreateUnitToken(unitStr);
        shieldedCount += 1;
        output += `~${scaledVal}~ ${uToken}`;
        continue;
      }

      output += rawToken;
    }

    output += sanitized.slice(lastIndex);

    return {
      sanitizedText: output,
      entitiesShieldedCount: shieldedCount
    };
  }

  public async sanitizeOutbound(prompt: string): Promise<string> {
    const res = await this.sanitizeOutboundWithStats(prompt);
    return res.sanitizedText;
  }
}