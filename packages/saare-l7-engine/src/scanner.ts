import { VolatileSessionVault } from "./vault";

export interface ScanReport {
  sanitizedText: string;
  replacementsCount: number;
  nonlinearClausesDetected: number;
  preservedInvariants: string[];
  categoriesHit: Record<string, number>;
}

const NONLINEAR_KEYWORDS = new Set([
  "sqrt",
  "log",
  "ln",
  "exp",
  "sin",
  "cos",
  "tan",
  "en",
  "de",
  "del",
  "la",
  "el",
  "los",
  "las",
  "y",
  "o",
  "a",
  "por",
  "con",
  "sin",
]);

export class OutboundScanner {
  private readonly vault: VolatileSessionVault;
  private readonly windowChars: number;

  private static readonly RATIO_SRC = String.raw`\b\d{1,3}(?:[.,]\d{1,4})?\s*%`;
  private static readonly NORM_SRC =
    String.raw`\b(?:art[ií]culo|art\.?|anexo|cap[ií]tulo|secci[oó]n|reglamento|directiva|ley|iso(?:/iec)?|rgpd|gdpr|dora|nis2|ens)\s+[a-z0-9.\-]+`;
  private static readonly NONLIN_OP_RE =
    /(?:\*\*|\^|\bsqrt\b|\blog\b|\bln\b|\bexp\b|\bsin\b|\bcos\b|\btan\b)/i;
  private static readonly NONLIN_CLAUSE_SRC =
    String.raw`[^\n.;:!?]*(?:\*\*|\^|\bsqrt\b|\blog\b|\bln\b|\bexp\b|\bsin\b|\bcos\b|\btan\b)[^\n.;:!?]*`;
  private static readonly DATE_SRC = String.raw`\b(?:0[1-9]|[12]\d|3[01])/(?:0[1-9]|1[0-2])/\d{4}\b`;
  private static readonly UNIT_TOKENS_SRC =
    String.raw`(?:EUR|USD|GBP|CHF|JPY|kWh|MWh|kW|MW|GW|kV|MV|kA|mA|dBu|dBm|€|\$|£|¥|kW|W|V|A|Hz|kHz|MHz|kg|g|mg|t|km|m|cm|mm|ms|ns|s|h|min|%|°C|K)`;
  private static readonly QTY_SRC = String.raw`(?<![A-Za-z0-9_~])[-+]?\d+(?:[.,]\d+)?\s*${OutboundScanner.UNIT_TOKENS_SRC}(?![A-Za-z0-9_~])`;
  private static readonly SECRET_SRC =
    String.raw`(?:sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{10,}|Bearer\s+[A-Za-z0-9._\-]{8,})`;
  private static readonly EMAIL_SRC = String.raw`\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b`;
  private static readonly CODE_ID_SRC = String.raw`\b[A-Z]{2,5}[-_]\d{2,8}\b`;
  private static readonly ENTITY_SRC =
    String.raw`\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9&.-]{1,}(?:\s+(?:de|del|la|las|los|y|&|SL|S\.L\.|SA|S\.A\.|Inc\.?|Corp\.?|Ltd\.?|GmbH|[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9&.-]{1,})){0,4}\b`;

  private static readonly OPERAND_RE = /\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+(?:[.,]\d+)?\b/g;
  private static readonly NUM_EXTRACT_RE = /[-+]?\d+(?:[.,]\d+)?/;

  private readonly cascadeRegex: RegExp;
  private readonly unitTailRegex: RegExp;

  constructor(vault: VolatileSessionVault, windowChars = 24) {
    this.vault = vault;
    this.windowChars = Math.max(8, Math.floor(windowChars));
    this.unitTailRegex = new RegExp(`${OutboundScanner.UNIT_TOKENS_SRC}$`, "i");

    const combined = [
      `(?<L1_RATIO>${OutboundScanner.RATIO_SRC})`,
      `(?<L1_NORM>${OutboundScanner.NORM_SRC})`,
      `(?<L2_NONLIN>${OutboundScanner.NONLIN_CLAUSE_SRC})`,
      `(?<L3_DATE>${OutboundScanner.DATE_SRC})`,
      `(?<L4_QTY>${OutboundScanner.QTY_SRC})`,
      `(?<L5_SECRET>${OutboundScanner.SECRET_SRC})`,
      `(?<L5_EMAIL>${OutboundScanner.EMAIL_SRC})`,
      `(?<L5_CODE>${OutboundScanner.CODE_ID_SRC})`,
      `(?<L5_ENTITY>${OutboundScanner.ENTITY_SRC})`,
    ].join("|");

    this.cascadeRegex = new RegExp(combined, "gi");
  }

  private parseNumber(raw: string): number | null {
    let cleaned = raw.trim().replace(/\s+/g, "");
    if (cleaned.includes(",") && cleaned.includes(".")) {
      if (cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")) {
        cleaned = cleaned.replace(/\./g, "").replace(",", ".");
      } else {
        cleaned = cleaned.replace(/,/g, "");
      }
    } else if (cleaned.includes(",")) {
      cleaned = cleaned.replace(",", ".");
    }
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  private contextWindow(text: string, start: number, end: number): string {
    const left = Math.max(0, start - this.windowChars);
    const right = Math.min(text.length, end + this.windowChars);
    return text.slice(left, right);
  }

  private async transformNonlinearClause(clause: string): Promise<string> {
    if (!OutboundScanner.NONLIN_OP_RE.test(clause)) {
      return clause;
    }
    const matches = Array.from(clause.matchAll(OutboundScanner.OPERAND_RE));
    if (matches.length === 0) return clause;

    let out = "";
    let last = 0;
    for (const m of matches) {
      const idx = m.index ?? 0;
      const tok = m[0];
      out += clause.slice(last, idx);
      if (NONLINEAR_KEYWORDS.has(tok.toLowerCase())) {
        out += tok;
      } else {
        out += await this.vault.tokenizeEntity(tok, "NONLIN");
      }
      last = idx + tok.length;
    }
    out += clause.slice(last);
    return out;
  }

  public async scanAndSanitize(text: string): Promise<ScanReport> {
    const preservedInvariants: string[] = [];
    const categoriesHit: Record<string, number> = {};
    let replacementsCount = 0;
    let nonlinearClausesDetected = 0;

    if (!text) {
      return {
        sanitizedText: "",
        replacementsCount: 0,
        nonlinearClausesDetected: 0,
        preservedInvariants,
        categoriesHit,
      };
    }

    const recordHit = (cat: string) => {
      replacementsCount += 1;
      categoriesHit[cat] = (categoriesHit[cat] ?? 0) + 1;
    };

    const parts: string[] = [];
    let lastIdx = 0;
    this.cascadeRegex.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = this.cascadeRegex.exec(text)) !== null) {
      const start = match.index;
      const matchedStr = match[0];
      const end = start + matchedStr.length;

      if (start > lastIdx) {
        parts.push(text.slice(lastIdx, start));
      }

      const groups = match.groups ?? {};
      if (groups.L1_RATIO || groups.L1_NORM) {
        parts.push(matchedStr);
        const kind = groups.L1_RATIO ? "L1_RATIO" : "L1_NORM";
        preservedInvariants.push(`${kind}:${matchedStr}@${JSON.stringify(this.contextWindow(text, start, end))}`);
      } else if (groups.L2_NONLIN) {
        nonlinearClausesDetected += 1;
        parts.push(await this.transformNonlinearClause(matchedStr));
        recordHit("L2_NONLIN");
      } else if (groups.L3_DATE) {
        parts.push(this.vault.shiftDateDdMmYyyy(matchedStr));
        recordHit("L3_DATE");
      } else if (groups.L4_QTY) {
        const numMatch = OutboundScanner.NUM_EXTRACT_RE.exec(matchedStr);
        const unitMatch = this.unitTailRegex.exec(matchedStr.trim());
        const parsedNum = numMatch ? this.parseNumber(numMatch[0]) : null;
        if (parsedNum !== null && unitMatch) {
          parts.push(this.vault.scaleLinearValue(parsedNum, unitMatch[0]));
        } else {
          parts.push(await this.vault.tokenizeEntity(matchedStr, "QTY"));
        }
        recordHit("L4_QTY");
      } else if (groups.L5_SECRET || groups.L5_EMAIL || groups.L5_CODE || groups.L5_ENTITY) {
        const cat = groups.L5_SECRET
          ? "SEC"
          : groups.L5_EMAIL
            ? "MAIL"
            : groups.L5_CODE
              ? "CODE"
              : "ENT";
        parts.push(await this.vault.tokenizeEntity(matchedStr, cat));
        recordHit(cat);
      } else {
        parts.push(matchedStr);
      }

      lastIdx = end;
    }

    if (lastIdx < text.length) {
      parts.push(text.slice(lastIdx));
    }

    return {
      sanitizedText: parts.join(""),
      replacementsCount,
      nonlinearClausesDetected,
      preservedInvariants,
      categoriesHit,
    };
  }
}