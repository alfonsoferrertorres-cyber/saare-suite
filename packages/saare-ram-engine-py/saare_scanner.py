from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

from saare_vault import SessionVault


@dataclass
class ScanReport:
    """Resultado de una pasada determinista O(n) sobre el texto saliente."""
    sanitized_text: str
    replacements_count: int = 0
    nonlinear_clauses_detected: int = 0
    preserved_invariants: list[str] = field(default_factory=list)
    categories_hit: dict[str, int] = field(default_factory=dict)

    def _record(self, category: str, count: int = 1) -> None:
        self.replacements_count += count
        self.categories_hit[category] = self.categories_hit.get(category, 0) + count


class OutboundScanner:
    """
    Escáner léxico determinista de una sola pasada O(n) en RAM (Zero-Disk)
    con cascada de precedencia de 5 niveles:
      Nivel 1: Invariantes normativos / ratios (ventana deslizante izq/der).
      Nivel 2: Cláusulas no lineales (derivación simbólica de operandos).
      Nivel 3: Fechas DD/MM/YYYY (desplazamiento afín en múltiplos de 7 días).
      Nivel 4: Magnitudes lineales con unidad (~valor~ Uk).
      Nivel 5: Entidades / identificadores / secretos (HMAC-BPE [A-Z]{3}-\\d{2}).
    """

    # Nivel 1: Ratios e índices normativos preservados
    _RATIO_RE = r"\b\d{1,3}(?:[.,]\d{1,4})?\s*%"
    _NORM_RE = (
        r"\b(?:art[ií]culo|art\.?|anexo|cap[ií]tulo|secci[oó]n|reglamento|"
        r"directiva|ley|iso(?:/iec)?|rgpd|gdpr|dora|nis2|ens)\s+[a-z0-9.\-]+"
    )

    # Nivel 2: Operadores no lineales y cláusula/expresión asociada
    _NONLINEAR_OP_RE = re.compile(
        r"(?:\*\*|\^|\bsqrt\b|\blog\b|\bln\b|\bexp\b|\bsin\b|\bcos\b|\btan\b)",
        re.IGNORECASE,
    )
    _NONLINEAR_CLAUSE_RE = (
        r"[^\n.;:!?]*(?:\*\*|\^|\bsqrt\b|\blog\b|\bln\b|\bexp\b|\bsin\b|\bcos\b|\btan\b)[^\n.;:!?]*"
    )
    _OPERAND_RE = re.compile(r"\b[A-Za-z_][A-Za-z0-9_]*\b|\b\d+(?:[.,]\d+)?\b")
    _NONLINEAR_KEYWORDS = {
        "sqrt", "log", "ln", "exp", "sin", "cos", "tan",
        "en", "de", "del", "la", "el", "los", "las", "y", "o", "a", "por", "con", "sin",
    }

    # Nivel 3: Fechas DD/MM/YYYY
    _DATE_RE = r"\b(?:0[1-9]|[12]\d|3[01])/(?:0[1-9]|1[0-2])/\d{4}\b"

    # Nivel 4: Magnitudes lineales numéricas seguidas de unidad conocida
    _UNIT_TOKENS = (
        r"(?:EUR|USD|GBP|CHF|JPY|kWh|MWh|kW|MW|GW|kV|MV|kA|mA|dBu|dBm|"
        r"€|\$|£|¥|kW|W|V|A|Hz|kHz|MHz|kg|g|mg|t|km|m|cm|mm|ms|ns|s|h|min|%|°C|K)"
    )
    _QUANTITY_RE = rf"(?<![A-Za-z0-9_~])[-+]?\d+(?:[.,]\d+)?\s*{_UNIT_TOKENS}(?![A-Za-z0-9_~])"

    # Nivel 5: Secretos comunes, emails, IBAN/DNI/NIF y entidades capitalizadas multi-palabra
    _SECRET_RE = (
        r"(?:sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{10,}|"
        r"Bearer\s+[A-Za-z0-9._\-]{8,})"
    )
    _EMAIL_RE = r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"
    _CODE_ID_RE = r"\b[A-Z]{2,5}[-_]\d{2,8}\b"
    _PROPER_ENTITY_RE = (
        r"\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9&.-]{1,}"
        r"(?:\s+(?:de|del|la|las|los|y|&|SL|S\.L\.|SA|S\.A\.|Inc\.?|Corp\.?|Ltd\.?|GmbH|"
        r"[A-ZÁÉÍÓÚÑ][a-záéíóúñ0-9&.-]{1,})){0,4}\b"
    )

    def __init__(self, vault: SessionVault, window_chars: int = 24) -> None:
        self.vault = vault
        self.window_chars = max(8, int(window_chars))

        # Cascada unificada de 5 niveles (orden de precedencia estricto)
        self._cascade_pattern = re.compile(
            rf"(?P<L1_RATIO>{self._RATIO_RE})"
            rf"|(?P<L1_NORM>{self._NORM_RE})"
            rf"|(?P<L2_NONLIN>{self._NONLINEAR_CLAUSE_RE})"
            rf"|(?P<L3_DATE>{self._DATE_RE})"
            rf"|(?P<L4_QTY>{self._QUANTITY_RE})"
            rf"|(?P<L5_SECRET>{self._SECRET_RE})"
            rf"|(?P<L5_EMAIL>{self._EMAIL_RE})"
            rf"|(?P<L5_CODE>{self._CODE_ID_RE})"
            rf"|(?P<L5_ENTITY>{self._PROPER_ENTITY_RE})",
            re.IGNORECASE,
        )

    @staticmethod
    def _parse_number(raw_num: str) -> Optional[float]:
        cleaned = raw_num.strip().replace(" ", "")
        # Si tiene coma y punto, asumimos coma decimal o punto decimal según posición
        if "," in cleaned and "." in cleaned:
            if cleaned.rfind(",") > cleaned.rfind("."):
                cleaned = cleaned.replace(".", "").replace(",", ".")
            else:
                cleaned = cleaned.replace(",", "")
        elif "," in cleaned:
            cleaned = cleaned.replace(",", ".")
        try:
            return float(cleaned)
        except ValueError:
            return None

    def _context_window(self, text: str, start: int, end: int) -> str:
        left = max(0, start - self.window_chars)
        right = min(len(text), end + self.window_chars)
        return text[left:right]

    def _transform_nonlinear_clause(self, clause: str) -> str:
        """Sustituye operandos numéricos/simbólicos dentro de cláusulas no lineales."""
        if not self._NONLINEAR_OP_RE.search(clause):
            return clause

        def _replace_operand(m: re.Match[str]) -> str:
            token_txt = m.group(0)
            if token_txt.lower() in self._NONLINEAR_KEYWORDS:
                return token_txt
            return self.vault.tokenize_entity(token_txt, "NONLIN")

        return _OPERAND_RE.sub(_replace_operand, clause)

    def scan_and_sanitize(self, text: str) -> ScanReport:
        """
        Ejecuta una pasada lineal O(n) sobre `text`, aplicando la cascada de 5 niveles
        y devolviendo el texto higienizado junto con la telemetría de sesión en RAM.
        """
        report = ScanReport(sanitized_text="")
        if not text:
            return report

        chunks: list[str] = []
        last_idx = 0

        for match in self._cascade_pattern.finditer(text):
            start, end = match.span()
            if start > last_idx:
                chunks.append(text[last_idx:start])

            kind = match.lastgroup or ""
            matched_str = match.group(0)

            if kind in ("L1_RATIO", "L1_NORM"):
                # Nivel 1: preservar invariantes normativos y ratios
                chunks.append(matched_str)
                report.preserved_invariants.append(
                    f"{kind}:{matched_str}@{self._context_window(text, start, end)!r}"
                )

            elif kind == "L2_NONLIN":
                # Nivel 2: derivación simbólica en cláusulas con operadores no lineales
                report.nonlinear_clauses_detected += 1
                transformed = self._transform_nonlinear_clause(matched_str)
                chunks.append(transformed)
                report._record("L2_NONLIN")

            elif kind == "L3_DATE":
                # Nivel 3: desplazamiento afín DD/MM/YYYY en múltiplos de 7 días
                shifted = self.vault.shift_date_ddmmyyyy(matched_str)
                chunks.append(shifted)
                report._record("L3_DATE")

            elif kind == "L4_QTY":
                # Nivel 4: magnitud lineal con unidad -> ~valor~ Uk
                num_match = re.search(r"[-+]?\d+(?:[.,]\d+)?", matched_str)
                unit_match = re.search(rf"{self._UNIT_TOKENS}$", matched_str.strip(), re.IGNORECASE)
                parsed_num = self._parse_number(num_match.group(0)) if num_match else None
                if parsed_num is not None and unit_match:
                    scaled_str = self.vault.scale_linear_value(parsed_num, unit_match.group(0))
                    chunks.append(scaled_str)
                    report._record("L4_QTY")
                else:
                    tok = self.vault.tokenize_entity(matched_str, "QTY")
                    chunks.append(tok)
                    report._record("L4_QTY")

            elif kind in ("L5_SECRET", "L5_EMAIL", "L5_CODE", "L5_ENTITY"):
                # Nivel 5: sustitución opaca HMAC-BPE [A-Z]{3}-\d{2}
                category_map = {
                    "L5_SECRET": "SEC",
                    "L5_EMAIL": "MAIL",
                    "L5_CODE": "CODE",
                    "L5_ENTITY": "ENT",
                }
                tok = self.vault.tokenize_entity(matched_str, category_map[kind])
                chunks.append(tok)
                report._record(kind)

            else:
                chunks.append(matched_str)

            last_idx = end

        if last_idx < len(text):
            chunks.append(text[last_idx:])

        report.sanitized_text = "".join(chunks)
        return report


if __name__ == "__main__":
    v = SessionVault(lock_ram=False)
    scanner = OutboundScanner(v)
    sample = (
        "Según el artículo 14 y la norma ISO 42001, con un margen del 15 %, "
        "el contrato con Cliente Acme Iberica SL por 12500 € vence el 15/12/2026. "
        "La potencia no lineal cumple P = x ** 2 + sqrt(y)."
    )
    res = scanner.scan_and_sanitize(sample)
    print("Original :", sample)
    print("Sanitizado:", res.sanitized_text)
    print("Reemplazos:", res.replacements_count, "| No lineales:", res.nonlinear_clauses_detected)
    print("Invariantes:", res.preserved_invariants)
    v.purge_and_close()