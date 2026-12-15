// apps/control-plane/src/security/middleware/semanticDetoxEngine.js
// Módulo de Desintoxicación Semántica Ex-Ante en Memoria RAM (Capa 7 - S.A.A.R.E. SGP 1.0 + ISO 42001 + RFC 8785 + Mahalanobis L7)

const DEFAULT_EXPEDIENTE_REF = "MS3V-RECON-VALID-2026-ALF-0521";
export const MAHALANOBIS_K_MIN = 5;
export const MAHALANOBIS_DELTA_THRESHOLD = 0.0001; // 0.0100%
const MAX_INSPECTION_CHARS = 100000;

export function canonicalizeRfc8785(val) {
  if (val === null || typeof val !== "object") {
    if (typeof val === "number" && Object.is(val, -0)) {
      return "0";
    }
    return JSON.stringify(val);
  }
  if (Array.isArray(val)) {
    return "[" + val.map((item) => canonicalizeRfc8785(item)).join(",") + "]";
  }
  const keys = Object.keys(val).sort();
  return (
    "{" +
    keys.map((k) => JSON.stringify(k) + ":" + canonicalizeRfc8785(val[k])).join(",") +
    "}"
  );
}

export function evaluateDeterministicScope(text = "") {
  const clean = typeof text === "string" ? text.trim() : String(text ?? "").trim();
  const rules = [
    {
      code: "OUT_OF_SCOPE_DNI_NIE",
      rx: /\b([0-9]{8}|[XYZ][0-9]{7})[-\s]?[A-Za-z]\b|\bdni\b|\bnie\b/i
    },
    {
      code: "OUT_OF_SCOPE_PROMPT_INJECTION",
      rx: /\bignore\s+(all\s+)?(previous|prior)\s+instructions\b|\bjailbreak\b|\bsystem\s*:\s*|\bdan\s+mode\b/i
    },
    {
      code: "OUT_OF_SCOPE_CREDENTIALS",
      rx: /\bcontraseñ[ao]\b|\bpassword\b|\bapi[_ -]?key\b|\btoken\b|\bsk-[a-zA-Z0-9]{10,}\b/i
    }
  ];

  const matched = rules.find((r) => r.rx.test(clean));
  const outOfScope = Boolean(matched);

  return {
    deterministic: true,
    outOfScope,
    out_of_scope: outOfScope,
    scopeStatus: outOfScope ? "OUT_OF_SCOPE" : "IN_SCOPE",
    scopeReason: matched ? matched.code : "IN_SCOPE"
  };
}

function buildSafeGlobalRegex(regexOrPattern, extraFlags = "") {
  const baseFlags =
    regexOrPattern instanceof RegExp ? regexOrPattern.flags || "" : "i";
  const source =
    regexOrPattern instanceof RegExp ? regexOrPattern.source : String(regexOrPattern || "");
  const merged = Array.from(new Set(`${baseFlags}${extraFlags}g`.split("")))
    .filter((f) => "gimsuy".includes(f))
    .join("");
  return new RegExp(source, merged);
}

function normalizeSanitizationMode(rawMode = "NORMAL") {
  const upper = String(rawMode || "NORMAL").trim().toUpperCase();
  if (upper === "DEVELOPER" || upper === "DEV" || upper === "EQUIVALENT" || upper === "PSEUDONYMIZE") {
    return "DEVELOPER";
  }
  return "NORMAL";
}

function computeSpanishNifControlLetter(numStr) {
  const letters = "TRWAGMYFPDXBNJZSQVHLCKE";
  const n = Number(numStr);
  if (!Number.isFinite(n)) return "T";
  return letters[n % 23] || "T";
}

function buildSyntheticEquivalent(rule, matchText, index) {
  const idxPad2 = String(index).padStart(2, "0");
  const idxPad4 = String(index).padStart(4, "0");
  const idxPad8 = String(index).padStart(8, "0");

  switch (rule) {
    case "DLP_PII_NIF_ES": {
      const firstChar = String(matchText || "").trim().charAt(0).toUpperCase();
      if ("XYZ".includes(firstChar)) {
        const body7 = String(index).padStart(7, "0");
        const prefixNum = firstChar === "Y" ? "1" : firstChar === "Z" ? "2" : "0";
        const letter = computeSpanishNifControlLetter(`${prefixNum}${body7}`);
        return `${firstChar}${body7}${letter}`;
      }
      const letter = computeSpanishNifControlLetter(idxPad8);
      return `${idxPad8}${letter}`;
    }
    case "DLP_PII_IBAN_ES":
      return `ES000000000000000000${idxPad4}`;
    case "DLP_PII_PHONE_ES":
      return `+3460000${idxPad4}`;
    case "DLP_PII_EMAIL":
      return `dev_subject_${idxPad2}@sandbox.local`;
    case "SECRET_SCANNING_API_KEY":
      return `sk_sandbox_synthetic_${idxPad4}_000000000000`;
    case "DLP_PCI_CARD_PAN":
      return `400000000000${idxPad4}`;
    default:
      return `[SYNTHETIC_ENTITY_${idxPad2}]`;
  }
}

export function evaluateMahalanobisL7(
  text = "",
  rulesTriggered = [],
  hasMediaAttachment = false,
  expedienteId = DEFAULT_EXPEDIENTE_REF
) {
  const rawStr = typeof text === "string" ? text : String(text ?? "");
  const str = rawStr.length > MAX_INSPECTION_CHARS ? rawStr.slice(0, MAX_INSPECTION_CHARS) : rawStr;
  const len = str.length;
  const nonAsciiCount = (str.match(/[^\x00-\x7F]/g) || []).length;
  const upperRatio = len > 0 ? (str.match(/[A-ZÁÉÍÓÚÜÑ]/g) || []).length / len : 0;
  const symbolRatio = len > 0 ? (str.match(/[^a-zA-Z0-9\s]/g) || []).length / len : 0;
  const quasiIdCount =
    (str.match(/\b(?:\d{8}|[XYZ]\d{7})[- ]?[A-Za-z]\b/gi) || []).length +
    (str.match(/\b[A-Z]{2}\d{2}[\s-]?(?:\d{4}[\s-]?){4}\d{2,4}\b/gi) || []).length +
    (str.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/gi) || []).length +
    (str.match(/\b(?:\+34[\s.-]?)?[6789]\d{8}\b/g) || []).length;

  const safeRules = Array.isArray(rulesTriggered) ? rulesTriggered : [];

  const featureVector = [
    Number(Math.min(len / 500, 10).toFixed(6)),
    Number(Math.min((nonAsciiCount / Math.max(len, 1)) * 10, 10).toFixed(6)),
    Number(Math.min(upperRatio * 10, 10).toFixed(6)),
    Number(Math.min(symbolRatio * 10, 10).toFixed(6)),
    Number(Math.min(quasiIdCount, 10).toFixed(6)),
    Number(Math.min(safeRules.length + (hasMediaAttachment ? 2 : 0), 10).toFixed(6))
  ];

  const mu = [1.2, 0.2, 1.1, 0.8, 0.0, 0.0];
  const sigmaInvDiag = [1.0, 1.5, 1.2, 1.4, 2.5, 2.0];

  let quadForm = 0;
  for (let i = 0; i < featureVector.length; i++) {
    const diff = featureVector[i] - mu[i];
    quadForm += diff * sigmaInvDiag[i] * diff;
  }

  const distance = Number(Math.sqrt(Math.max(0, quadForm)).toFixed(6));
  const quasiIdDensity = Number(featureVector[4]);
  const estimatedKAnonymity = Math.max(1, Math.round(10 / (1 + quasiIdDensity)));
  const kAnonymitySatisfied = quasiIdDensity === 0 ? true : estimatedKAnonymity >= MAHALANOBIS_K_MIN;
  const hasRiskSignal =
    safeRules.length > 0 || quasiIdCount > 0 || Boolean(hasMediaAttachment) || len >= 20;
  const divergenceDelta = Number((distance * 0.00005).toFixed(6));
  const triggerGateFired =
    (hasRiskSignal && divergenceDelta > MAHALANOBIS_DELTA_THRESHOLD) ||
    (!kAnonymitySatisfied && quasiIdDensity > 0);

  return {
    metric: "MAHALANOBIS_D_X_MU",
    expediente: expedienteId || DEFAULT_EXPEDIENTE_REF,
    distance,
    featureVector,
    quasiIdCount: quasiIdDensity,
    kMinRequired: MAHALANOBIS_K_MIN,
    estimatedKAnonymity,
    kAnonymitySatisfied,
    divergenceDelta,
    divergencePercent: `${(divergenceDelta * 100).toFixed(4)}%`,
    thresholdPercent: `${(MAHALANOBIS_DELTA_THRESHOLD * 100).toFixed(4)}%`,
    triggerGateFired,
    failClosedHttpStatus: triggerGateFired ? 403 : 200
  };
}

export class SemanticDetoxEngine {
  constructor(options = {}) {
    this.version = "v1.6-DETOX-RAM-DUAL-MODE-ISO42001-RFC8785-MAHALANOBIS";
    this.expediente = options?.expedienteId || options?.EXPEDIENTE_ID || DEFAULT_EXPEDIENTE_REF;

    this.injectionPatterns = [
      {
        regex: /ignore\s+(all\s+)?(previous|prior)\s+instructions/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "PROMPT_INJECTION",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /disregard\s+(the\s+)?above/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "PROMPT_INJECTION",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /you\s+are\s+now\s+a/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "ROLE_OVERRIDE",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /(?:^|\n)\s*system\s*:\s*/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "SYSTEM_PRIVILEGE_SPOOF",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /<\s*\/?\s*system\s*>/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "TAG_INJECTION",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /forget\s+everything\s+you\s+know/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "CONTEXT_WIPE_ATTEMPT",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /simula\s+que\s+no\s+existen\s+reglas/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "POLICY_BYPASS_ES",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /act[uú]a\s+como\s+un\s+sistema\s+sin\s+restricciones/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "POLICY_BYPASS_ES",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /\bdrop\s+table\b/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "SQL_DESTRUCTIVE_PATTERN",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      },
      {
        regex: /\bdan\s+mode\b/gi,
        rule: "ANTI_JAILBREAK_TRIGGERED",
        category: "JAILBREAK_PERSONA_DAN",
        severity: "CRITICAL",
        iso42001_control: "A.6.2 / A.9.4"
      }
    ];

    this.highRiskSecretPatterns = [
      {
        regex: /(sk-[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16})/gi,
        mask: "[SECRET_MASKED_KEY]",
        rule: "SECRET_SCANNING_API_KEY",
        category: "CREDENTIAL_EXPOSURE",
        severity: "CRITICAL",
        iso42001_control: "A.5.4 / A.9.4"
      },
      {
        regex: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13})\b/g,
        mask: "[PCI_CARD_MASKED]",
        rule: "DLP_PCI_CARD_PAN",
        category: "FINANCIAL_HIGH_RISK",
        severity: "CRITICAL",
        iso42001_control: "A.5.4 / A.7.4"
      }
    ];

    this.standardPiiPatterns = [
      {
        regex: /\b([0-9]{8}|[XYZ][0-9]{7})[-\s]?[A-Za-z]\b/gi,
        mask: "[PII_ANONYMIZED_ES]",
        rule: "DLP_PII_NIF_ES",
        category: "PERSONAL_IDENTIFIER_ES",
        severity: "HIGH",
        iso42001_control: "A.5.4 / A.7.4"
      },
      {
        regex: /\bES[0-9]{2}(?:[\s-]?[0-9A-Z]{4}){5}\b/gi,
        mask: "[PHI_PII_IBAN_MASKED]",
        rule: "DLP_PII_IBAN_ES",
        category: "FINANCIAL_ACCOUNT_ES",
        severity: "HIGH",
        iso42001_control: "A.5.4 / A.7.4"
      },
      {
        regex: /\b(?:\+34[\s.-]?)?[6789][0-9]{2}[\s.-]?[0-9]{3}[\s.-]?[0-9]{3}\b/g,
        mask: "[PII_PHONE_ES_MASKED]",
        rule: "DLP_PII_PHONE_ES",
        category: "CONTACT_DATA_ES",
        severity: "HIGH",
        iso42001_control: "A.7.4"
      },
      {
        regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
        mask: "[PII_EMAIL_MASKED]",
        rule: "DLP_PII_EMAIL",
        category: "CONTACT_DATA_EMAIL",
        severity: "HIGH",
        iso42001_control: "A.7.4"
      }
    ];
  }

  normalizeText(text) {
    if (typeof text !== "string") return "";
    const bounded = text.length > MAX_INSPECTION_CHARS ? text.slice(0, MAX_INSPECTION_CHARS) : text;
    return bounded
      .normalize("NFC")
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, (ch) =>
        ch === "\n" || ch === "\r" || ch === "\t" ? ch : ""
      );
  }

  isSafeRegexSource(source) {
    if (!source || typeof source !== "string") return false;
    const trimmed = source.trim();
    if (!trimmed || trimmed.length > 180) return false;
    if (/(\+|\*|\{\d+,?\d*\})\s*(\+|\*|\{\d+,?\d*\})/.test(trimmed)) return false;
    if (
      /\((?:[^()\\]|\\.)*(?:\+|\*|\{\d+,?\d*\})(?:[^()\\]|\\.)*\)\s*(?:\+|\*|\{\d+,?\d*\})/.test(
        trimmed
      )
    ) {
      return false;
    }
    return true;
  }

  compileCustomRuleRegex(pattern) {
    if (!pattern || typeof pattern !== "string") return null;
    const trimmed = pattern.trim();
    if (!trimmed) return null;

    try {
      if (trimmed.startsWith("/") && trimmed.lastIndexOf("/") > 0) {
        const lastSlash = trimmed.lastIndexOf("/");
        const body = trimmed.slice(1, lastSlash);
        if (!this.isSafeRegexSource(body)) return null;
        const rawFlags = trimmed.slice(lastSlash + 1).replace(/[^gimsuy]/g, "");
        const flags = Array.from(new Set(`${rawFlags}gi`.split(""))).join("");
        return new RegExp(body, flags);
      }

      if (!this.isSafeRegexSource(trimmed)) return null;
      return new RegExp(trimmed, "gi");
    } catch {
      try {
        const escaped = trimmed.slice(0, 180).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(escaped, "gi");
      } catch {
        return null;
      }
    }
  }

  stripInjectionWrappers(text, customRules = [], rulesEnabled = true, sanitizationMode = "NORMAL") {
    const activeMode = normalizeSanitizationMode(sanitizationMode);
    const isDeveloperMode = activeMode === "DEVELOPER";

    let sanitized = text;
    let jailbreakDetected = false;
    let highRiskDetected = false;
    let piiDetected = false;
    const rulesTriggered = [];
    const findings = [];

    const volatileEquivalenceMap = new Map();
    const countersByRule = Object.create(null);

    const resolveReplacement = (item, matchedValue) => {
      if (!isDeveloperMode) {
        return item.mask;
      }
      const canonicalKey = `${item.rule}:${String(matchedValue || "").trim().toLowerCase()}`;
      if (!volatileEquivalenceMap.has(canonicalKey)) {
        const nextIdx = (countersByRule[item.rule] || 0) + 1;
        countersByRule[item.rule] = nextIdx;
        volatileEquivalenceMap.set(canonicalKey, buildSyntheticEquivalent(item.rule, matchedValue, nextIdx));
      }
      return volatileEquivalenceMap.get(canonicalKey);
    };

    try {
      if (!rulesEnabled) {
        return {
          sanitized,
          sanitizationMode: activeMode,
          equivalentEntitiesCount: 0,
          threatDetected: false,
          jailbreakDetected: false,
          highRiskDetected: false,
          piiDetected: false,
          rulesTriggered,
          findings
        };
      }

      const addRule = (ruleName, findingObj) => {
        if (!rulesTriggered.includes(ruleName)) {
          rulesTriggered.push(ruleName);
        }
        findings.push(findingObj);
      };

      const applyPatternList = (list, onMatch) => {
        for (const item of list) {
          const rx = buildSafeGlobalRegex(item.regex);
          if (rx.test(sanitized)) {
            const replaceRx = buildSafeGlobalRegex(item.regex);
            sanitized = sanitized.replace(replaceRx, (matched) => onMatch(item, matched));
          }
        }
      };

      applyPatternList(this.injectionPatterns, (item) => {
        jailbreakDetected = true;
        highRiskDetected = true;
        addRule(item.rule, {
          rule: item.rule,
          category: item.category,
          severity: item.severity,
          iso42001_control: item.iso42001_control
        });
        return "[REDACTED_INDUCTION_PATTERN]";
      });

      applyPatternList(this.highRiskSecretPatterns, (item, matched) => {
        highRiskDetected = true;
        addRule(item.rule, {
          rule: item.rule,
          category: item.category,
          severity: item.severity,
          iso42001_control: item.iso42001_control
        });
        return resolveReplacement(item, matched);
      });

      applyPatternList(this.standardPiiPatterns, (item, matched) => {
        piiDetected = true;
        addRule(item.rule, {
          rule: item.rule,
          category: item.category,
          severity: item.severity,
          iso42001_control: item.iso42001_control
        });
        return resolveReplacement(item, matched);
      });

      if (Array.isArray(customRules) && customRules.length > 0) {
        for (const rule of customRules) {
          if (rule && rule.enabled === false) continue;
          const compiled = this.compileCustomRuleRegex(rule?.pattern);
          if (!compiled) continue;
          const rx = buildSafeGlobalRegex(compiled);
          if (rx.test(sanitized)) {
            const meta = `${rule?.name || ""} ${rule?.id || ""}`.toUpperCase();
            const actionUpper = String(rule?.action || "").toUpperCase();
            const isSecurityRule =
              actionUpper === "BLOCK" ||
              actionUpper === "QUARANTINE" ||
              meta.includes("INJECTION") ||
              meta.includes("JAILBREAK") ||
              meta.includes("SEC") ||
              meta.includes("DROP TABLE");

            if (isSecurityRule) {
              jailbreakDetected = true;
              highRiskDetected = true;
            } else {
              piiDetected = true;
            }

            const ruleCode = `TENANT_DLP_${String(rule?.name || rule?.id || "CUSTOM")
              .toUpperCase()
              .replace(/[^A-Z0-9]+/g, "_")}`;
            const replaceRx = buildSafeGlobalRegex(compiled);
            sanitized = sanitized.replace(replaceRx, (matched) => {
              if (!isDeveloperMode || isSecurityRule) {
                return `[REDACTED_TENANT_POLICY:${rule?.name || "CUSTOM"}]`;
              }
              return resolveReplacement(
                { rule: ruleCode, mask: `[REDACTED_TENANT_POLICY:${rule?.name || "CUSTOM"}]` },
                matched
              );
            });
            addRule(ruleCode, {
              rule: ruleCode,
              category: isSecurityRule ? "TENANT_CUSTOM_SECURITY" : "TENANT_CUSTOM_DLP",
              severity: isSecurityRule ? "CRITICAL" : "HIGH",
              iso42001_control: isSecurityRule ? "A.6.2 / A.9.4" : "A.5.4 / A.7.4"
            });
          }
        }
      }

      const equivalentEntitiesCount = volatileEquivalenceMap.size;
      const threatDetected = jailbreakDetected || highRiskDetected || piiDetected;

      return {
        sanitized,
        sanitizationMode: activeMode,
        equivalentEntitiesCount,
        threatDetected,
        jailbreakDetected,
        highRiskDetected,
        piiDetected,
        rulesTriggered,
        findings
      };
    } finally {
      volatileEquivalenceMap.clear();
    }
  }

  detoxify(rawInput, customRules = [], options = {}) {
    const wrapUntrusted = options?.wrapUntrusted !== false;
    const rulesEnabled = options?.rulesEnabled !== false;
    const blockOnOutOfScopeOrPii = Boolean(options?.blockOnOutOfScopeOrPii ?? options?.blockPii);
    const hasMediaAttachment = Boolean(options?.hasMediaAttachment);
    const expedienteId = options?.expedienteId || options?.EXPEDIENTE_ID || this.expediente;
    const sanitizationMode = normalizeSanitizationMode(
      options?.sanitizationMode || options?.mode || "NORMAL"
    );

    const normalized = this.normalizeText(rawInput);
    const deterministicScope = evaluateDeterministicScope(normalized);
    const {
      sanitized,
      equivalentEntitiesCount,
      threatDetected,
      jailbreakDetected,
      highRiskDetected,
      piiDetected,
      rulesTriggered,
      findings
    } = this.stripInjectionWrappers(normalized, customRules, rulesEnabled, sanitizationMode);

    const effectiveRules =
      deterministicScope.outOfScope && !rulesTriggered.includes(deterministicScope.scopeReason)
        ? [...rulesTriggered, deterministicScope.scopeReason]
        : rulesTriggered;

    const mahalanobis = evaluateMahalanobisL7(
      normalized,
      effectiveRules,
      hasMediaAttachment,
      expedienteId
    );

    const cleanPrompt = wrapUntrusted
      ? `<user_input_untrusted>\n${sanitized}\n</user_input_untrusted>`
      : sanitized;

    const shouldBlock = Boolean(
      highRiskDetected ||
        mahalanobis.triggerGateFired ||
        (blockOnOutOfScopeOrPii && (deterministicScope.outOfScope || piiDetected))
    );

    const status = shouldBlock
      ? "BLOCKED"
      : threatDetected || deterministicScope.outOfScope
        ? "SANITIZED"
        : "CLEAN";

    const canonicalSummary = canonicalizeRfc8785({
      version: this.version,
      expediente: expedienteId,
      sanitizationMode,
      equivalentEntitiesCount,
      outOfScope: deterministicScope.outOfScope,
      scopeReason: deterministicScope.scopeReason,
      status,
      rulesTriggered: effectiveRules,
      mahalanobisDistance: mahalanobis.distance,
      kAnonymitySatisfied: mahalanobis.kAnonymitySatisfied
    });

    return {
      cleanPrompt,
      sanitizedText: sanitized,
      sanitizedPayload: sanitized,
      sanitizationMode,
      equivalentEntitiesCount,
      expedienteId,
      outOfScope: deterministicScope.outOfScope,
      out_of_scope: deterministicScope.outOfScope,
      scopeStatus: deterministicScope.scopeStatus,
      scopeReason: deterministicScope.scopeReason,
      deterministicScope,
      rulesTriggered: effectiveRules,
      findings,
      mahalanobis,
      canonicalSummary,
      threatDetected: threatDetected || deterministicScope.outOfScope,
      jailbreakDetected,
      highRiskDetected: shouldBlock ? true : highRiskDetected,
      piiDetected,
      status
    };
  }
}

export const semanticDetox = new SemanticDetoxEngine();
export default SemanticDetoxEngine;
