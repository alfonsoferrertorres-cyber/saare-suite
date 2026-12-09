"""
saare_stream.py
Rehidratador en Streaming con Búfer Deslizante y Cuarentena Anti-Exfiltración
Protocolo S.A.A.R.E. / MS3V
Autoría: Alfonso Ferrer Torres — Gabinete Técnico Comercial MS3V
"""

import re
from datetime import datetime, timedelta
from typing import Iterator, Optional, Set
from urllib.parse import urlparse
from saare_vault import SessionVault


class StreamRehydratorGate:
    """
    Procesa el flujo de retorno token a token (SSE) en memoria volátil:
    1. Intercepta recursos Markdown (![...](...) y [...](...)) en cuarentena antes de renderizar.
    2. Rehidrata en O(1) tokens BPE, magnitudes escaladas (~V~ Ui) y fechas desplazadas.
    """

    _COMPLETE_BPE = re.compile(r"^[A-Z]{3}-\d{2}$")
    _COMPLETE_DATE = re.compile(r"^\d{2}/\d{2}/\d{4}$")
    _COMPLETE_SCALED = re.compile(r"^~\d+(?:\.\d+)?~(?:\s*U\d+)?$")

    _PARTIAL_BPE = re.compile(r"^[A-Z]{1,3}(?:-\d{0,2})?$")
    _PARTIAL_DATE = re.compile(r"^\d{1,2}(?:/\d{0,2}(?:/\d{0,4})?)?$")
    _PARTIAL_SCALED = re.compile(r"^~\d*(?:\.\d*)?(?:~(?:\s*(?:U\d*)?)?)?$")

    _SCALED_BLOCK = re.compile(r"~(\d+(?:\.\d+)?)~(?:\s*(U\d+))?")
    _DATE_BLOCK = re.compile(r"\b\d{2}/\d{2}/\d{4}\b")
    _MD_RESOURCE = re.compile(r"^(!?)\[(.*?)\]\((.*?)\)$", re.DOTALL)

    def __init__(self, vault: SessionVault, allowed_domains: Optional[Set[str]] = None):
        self.vault = vault
        self.allowed_domains: Set[str] = {d.lower() for d in (allowed_domains or set())}

    def rehydrate_block(self, text: str) -> str:
        """Rehidrata un fragmento cerrado en O(1) usando la bóveda en RAM."""
        restored = text

        # 1. Desescalado numérico inverso (V_real = V_opaco / k)
        def unscale_number(match: re.Match) -> str:
            scaled_val = float(match.group(1))
            u_token = match.group(2)
            if self.vault.scale_factor == 0:
                return match.group(0)
            real_val = round(scaled_val / self.vault.scale_factor, 2)
            formatted_val = f"{real_val:g}" if real_val.is_integer() else f"{real_val:.2f}"
            unit = ""
            if u_token:
                resolved_u = self.vault.resolve_unit_token(u_token)
                if resolved_u:
                    unit = f" {resolved_u}"
            return f"{formatted_val}{unit}"

        restored = self._SCALED_BLOCK.sub(unscale_number, restored)

        # 2. Restitución de fechas desplazadas (T_real = T_opaco + Δt)
        def unshift_date(match: re.Match) -> str:
            date_str = match.group(0)
            try:
                dt = datetime.strptime(date_str, "%d/%m/%Y")
                return (dt + timedelta(days=self.vault.epoch_shift_days)).strftime("%d/%m/%Y")
            except ValueError:
                return date_str

        restored = self._DATE_BLOCK.sub(unshift_date, restored)

        # 3. Sustitución inversa de tokens BPE y constantes simbólicas
        for token, real_value in self.vault.all_reverse_tokens().items():
            restored = restored.replace(token, real_value)

        return restored

    def _inspect_markdown_quarantine(self, md_chunk: str) -> str:
        """
        Compuerta Anti-Exfiltración: evalúa imágenes y enlaces antes de emitirlos al cliente.
        """
        md_match = self._MD_RESOURCE.match(md_chunk)
        if not md_match:
            return self.rehydrate_block(md_chunk)

        is_image = bool(md_match.group(1))
        label_text = self.rehydrate_block(md_match.group(2))
        raw_url = md_match.group(3).strip()

        # Bloqueo determinista de imágenes externas (vector de exfiltración automática HTTP GET)
        if is_image:
            return "[IMAGEN_EXTERNA_BLOQUEADA_POR_SEGURIDAD]"

        parsed = urlparse(raw_url)
        domain = parsed.netloc.lower()

        if parsed.scheme and parsed.scheme.lower() not in {"http", "https"}:
            return f"{label_text} [ESQUEMA_URL_BLOQUEADO]"

        has_dynamic_payload = bool(parsed.query or parsed.fragment)
        has_suspicious_path = len(parsed.path) > 80
        is_domain_allowed = any(
            domain == allowed or domain.endswith("." + allowed)
            for allowed in self.allowed_domains
        )

        if has_dynamic_payload or has_suspicious_path or not is_domain_allowed:
            return f"{label_text} [ENLACE_EXTERNO_BLOQUEADO]"

        return f"[{label_text}]({raw_url})"

    def process_stream(self, token_stream: Iterator[str]) -> Iterator[str]:
        """
        Búfer deslizante dual en RAM:
        - Estado NORMAL: retención mínima (<= 22 chars) para rehidratación en tiempo real.
        - Estado CUARENTENA: retención aislada (<= 512 chars) para neutralizar URLs dinámicas.
        """
        buffer = ""
        in_md_quarantine = False

        for chunk in token_stream:
            for char in chunk:
                # Rama 1: Estado de cuarentena Markdown
                if in_md_quarantine:
                    buffer += char
                    if len(buffer) == 2 and buffer[0] == "!" and char != "[":
                        yield self.rehydrate_block(buffer)
                        buffer = ""
                        in_md_quarantine = False
                        continue

                    if char == ")" and "](" in buffer:
                        yield self._inspect_markdown_quarantine(buffer)
                        buffer = ""
                        in_md_quarantine = False
                        continue

                    if "]" in buffer:
                        close_idx = buffer.rfind("]")
                        if len(buffer) > close_idx + 1 and buffer[close_idx + 1] != "(":
                            yield self.rehydrate_block(buffer)
                            buffer = ""
                            in_md_quarantine = False
                            continue

                    if len(buffer) > 512:
                        yield "[BLOQUE_SOSPECHOSO_TRUNCADO]"
                        buffer = ""
                        in_md_quarantine = False
                    continue

                # Rama 2: Disparador de cuarentena ('!' o '[')
                if char in {"!", "["}:
                    if buffer:
                        yield self.rehydrate_block(buffer)
                    buffer = char
                    in_md_quarantine = True
                    continue

                # Rama 3: Flujo normal con paso directo (0 ms) o retención mínima
                if not buffer and not (char == "~" or char.isdigit() or ("A" <= char <= "Z")):
                    yield char
                    continue

                candidate = buffer + char

                if self._COMPLETE_BPE.match(candidate) or self._COMPLETE_DATE.match(candidate):
                    yield self.rehydrate_block(candidate)
                    buffer = ""
                    continue

                if self._COMPLETE_SCALED.match(buffer) and not (char.isspace() or char == "U" or char.isdigit()):
                    yield self.rehydrate_block(buffer)
                    buffer = ""
                    if not (char == "~" or char.isdigit() or ("A" <= char <= "Z")):
                        yield char
                    else:
                        buffer = char
                    continue

                if (
                    self._PARTIAL_BPE.match(candidate)
                    or self._PARTIAL_DATE.match(candidate)
                    or self._PARTIAL_SCALED.match(candidate)
                ):
                    buffer = candidate
                    if len(buffer) > 22:
                        yield self.rehydrate_block(buffer)
                        buffer = ""
                else:
                    if buffer:
                        yield self.rehydrate_block(buffer)
                        buffer = ""

                    if char == "~" or char.isdigit() or ("A" <= char <= "Z"):
                        buffer = char
                    else:
                        yield char

        if buffer:
            if in_md_quarantine:
                yield self._inspect_markdown_quarantine(buffer)
            else:
                yield self.rehydrate_block(buffer)
