"""
saare_scanner.py
Escáner Léxico Determinista Ex-Ante (O(n)) — Protocolo S.A.A.R.E. / MS3V
Autoría: Alfonso Ferrer Torres — Gabinete Técnico Comercial MS3V
"""

import re
from datetime import datetime, timedelta
from saare_vault import SessionVault


class OutboundScanner:
    """
    Transforma el flujo de entrada antes de tocar la red mediante cascada léxica
    de 5 niveles: entidades BPE, desplazamiento temporal, invarianza estructural/ratios,
    detección de no linealidad por cláusula y escalado lineal reversible.
    """

    UNIT_WHITELIST = {
        "€", "$", "usd", "eur", "kw", "mw", "w", "v", "kv",
        "a", "ma", "hz", "khz", "mhz", "kg", "g", "m", "km", "ohm", "ω"
    }
    STRUCTURAL_PREFIXES = {
        "art", "art.", "artículo", "articulo", "capítulo", "capitulo",
        "iso", "une", "iec", "fase", "paso", "versión", "version",
        "v", "n.º", "num", "ref", "ref.", "patente", "anexo"
    }
    NONLINEAR_OPERATORS = {
        "^", "**", "²", "³", "sqrt", "log", "ln", "sin", "cos", "tan", "exp"
    }

    _DATE_PATTERN = re.compile(r"\b\d{2}/\d{2}/\d{4}\b")
    _NUM_UNIT_PATTERN = re.compile(r"(?<!\w)(\d+(?:[.,]\d+)?)(?:\s*([a-zA-Z€$%‰ωΩ]+))?")

    def __init__(self, vault: SessionVault):
        self.vault = vault

    def _is_nonlinear_clause(self, text: str, span_start: int, span_end: int) -> bool:
        """
        Evalúa la ventana sintáctica de la cláusula delimitadora en busca de operadores
        no lineales o productos entre magnitudes con unidad.
        """
        clause_start = max(
            text.rfind(".", 0, span_start),
            text.rfind(";", 0, span_start),
            text.rfind("\n", 0, span_start),
        ) + 1
        next_dot = text.find(".", span_end)
        next_semi = text.find(";", span_end)
        candidates = [p for p in (next_dot, next_semi) if p != -1]
        clause_end = min(candidates) if candidates else len(text)

        clause = text[clause_start:clause_end].lower()
        return any(op in clause for op in self.NONLINEAR_OPERATORS)

    @staticmethod
    def _parse_number(num_str: str) -> float:
        if "." in num_str and "," in num_str:
            return float(num_str.replace(".", "").replace(",", "."))
        return float(num_str.replace(",", "."))

    def sanitize_outbound(self, prompt: str) -> str:
        """
        Ejecuta la sanitización cifrada ex-ante en RAM sobre el texto saliente.
        """
        sanitized = prompt

        # Nivel 0: Sustitución de entidades nombradas / secretos industriales por tokens BPE
        for entity in self.vault.known_entities:
            if entity in sanitized:
                token = self.vault.get_or_create_bpe_token(entity)
                sanitized = sanitized.replace(entity, token)

        # Nivel 1: Desplazamiento temporal afín (T_opaco = T_real - Δt)
        def shift_date(match: re.Match) -> str:
            date_str = match.group(0)
            try:
                dt = datetime.strptime(date_str, "%d/%m/%Y")
                shifted = dt - timedelta(days=self.vault.epoch_shift_days)
                return shifted.strftime("%d/%m/%Y")
            except ValueError:
                return date_str

        sanitized = self._DATE_PATTERN.sub(shift_date, sanitized)

        # Niveles 2 a 5: Cascada léxica sobre magnitudes numéricas
        def classify_and_transform(match: re.Match) -> str:
            full_match = match.group(0)
            num_str = match.group(1)
            unit_str = match.group(2) or ""
            start, end = match.span()

            # Ventana deslizante izquierda para detectar índices estructurales
            left_window = sanitized[max(0, start - 18):start].lower().strip().split()
            prev_word = left_window[-1] if left_window else ""

            # Nivel 2: Índices estructurales y normativa (Inmutables)
            if prev_word in self.STRUCTURAL_PREFIXES:
                return full_match

            # Nivel 3: Porcentajes y ratios adimensionales (Invariantes)
            if unit_str in {"%", "‰", "ppm"}:
                return full_match

            val = self._parse_number(num_str)

            # Nivel 4: Contexto No Lineal -> Abstracción simbólica algebraica
            if self._is_nonlinear_clause(sanitized, start, end):
                return self.vault.get_or_create_bpe_token(full_match)

            # Nivel 5: Magnitud lineal con unidad -> Escalado reversible V * k
            if unit_str.lower() in self.UNIT_WHITELIST:
                scaled_val = round(val * self.vault.scale_factor, 4)
                u_token = self.vault.get_or_create_unit_token(unit_str)
                return f"~{scaled_val}~ {u_token}"

            return full_match

        return self._NUM_UNIT_PATTERN.sub(classify_and_transform, sanitized)
