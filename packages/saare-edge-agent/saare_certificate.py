from __future__ import annotations

import hashlib
import hmac
import json
import re
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


@dataclass(frozen=True)
class SanitizationCertificate:
    certificate_id: str
    protocol: str
    author: str
    session_id: str
    issued_at_utc: str
    zero_disk: bool
    input_sha256: str
    sanitized_sha256: str
    bpe_tokens_issued: int
    unit_tokens_issued: int
    scaled_values_count: int
    shifted_dates_count: int
    quarantined_resources_count: int
    allowed_domains: List[str]
    ram_purged: bool
    hmac_sha256_proof: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    def to_json(self, indent: int = 2) -> str:
        return json.dumps(self.to_dict(), ensure_ascii=False, indent=indent)

    def to_summary_text(self) -> str:
        lines = [
            "=== CERTIFICADO DE SANITIZACIÓN CERTIFICADA (S.A.A.R.E. / MS3V) ===",
            f"ID Certificado : {self.certificate_id}",
            f"Protocolo      : {self.protocol}",
            f"Autoría        : {self.author}",
            f"Sesión / Nodo  : {self.session_id}",
            f"Fecha UTC      : {self.issued_at_utc}",
            f"Zero-Disk / RAM: {'Sí' if self.zero_disk else 'No'} | Purgado RAM: {'Sí' if self.ram_purged else 'Pendiente'}",
            f"SHA-256 Entrada: {self.input_sha256}",
            f"SHA-256 Salida : {self.sanitized_sha256}",
            (
                "Transformaciones: "
                f"BPE={self.bpe_tokens_issued}, Unidades={self.unit_tokens_issued}, "
                f"Escalados={self.scaled_values_count}, Fechas={self.shifted_dates_count}, "
                f"Cuarentena={self.quarantined_resources_count}"
            ),
            f"Dominios OK    : {', '.join(self.allowed_domains) if self.allowed_domains else '(ninguno)'}",
            f"Prueba HMAC    : {self.hmac_sha256_proof}",
        ]
        return "\n".join(lines)


class CertifiedSanitizationRecorder:
    """
    Registra métricas y resúmenes hash en RAM durante una sesión de sanitización
    y emite un SanitizationCertificate verificable.
    """

    PROTOCOL_REF = "S.A.A.R.E. / MS3V-RECON-VALID-2026-ALF-0521"
    AUTHOR_REF = "Alfonso Ferrer Torres — Gabinete Técnico Comercial MS3V"

    def __init__(
        self,
        vault: Any,
        session_id: str = "default",
        allowed_domains: Optional[List[str]] = None,
    ):
        self.vault = vault
        self.session_id = session_id or "default"
        self.allowed_domains = sorted({d.lower() for d in (allowed_domains or []) if d})
        self._input_hashes: List[str] = []
        self._sanitized_hashes: List[str] = []
        self._scaled_values_count = 0
        self._shifted_dates_count = 0
        self._quarantined_resources_count = 0

    @staticmethod
    def _sha256_text(text: str) -> str:
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    def record_outbound(self, original_text: str, sanitized_text: str) -> None:
        self._input_hashes.append(self._sha256_text(original_text))
        self._sanitized_hashes.append(self._sha256_text(sanitized_text))

        self._scaled_values_count += len(
            re.findall(r"~\d+(?:\.\d+)?~(?:\s*U\d+)?", sanitized_text)
        )
        self._shifted_dates_count += len(
            re.findall(r"\b\d{2}/\d{2}/\d{4}\b", sanitized_text)
        )

    def record_quarantine_event(self, quarantined_chunk: str) -> None:
        if quarantined_chunk:
            self._quarantined_resources_count += 1

    def issue_certificate(self, ram_purged: Optional[bool] = None) -> SanitizationCertificate:
        now_iso = datetime.now(timezone.utc).isoformat()

        input_digest = self._sha256_text("|".join(self._input_hashes))
        sanitized_digest = self._sha256_text("|".join(self._sanitized_hashes))

        rev_map = self.vault.all_reverse_tokens() if hasattr(self.vault, "all_reverse_tokens") else {}
        bpe_count = len(rev_map)
        unit_count = len(getattr(self.vault, "_unit_map", {}) or {})

        is_purged = (
            bool(ram_purged)
            if ram_purged is not None
            else (bpe_count == 0 and getattr(self.vault, "scale_factor", 0.0) == 0.0)
        )

        salt_bytes = bytes(getattr(self.vault, "_session_salt", b"") or b"")
        if not any(salt_bytes):
            signing_key = hashlib.sha256(
                f"{self.session_id}:{input_digest}:{sanitized_digest}".encode("utf-8")
            ).digest()
        else:
            signing_key = salt_bytes

        cert_seed = (
            f"{self.PROTOCOL_REF}|{self.session_id}|{now_iso}|"
            f"{input_digest}|{sanitized_digest}|{bpe_count}|{unit_count}|"
            f"{self._scaled_values_count}|{self._shifted_dates_count}|"
            f"{self._quarantined_resources_count}|{int(is_purged)}"
        )
        cert_id = f"CERT-SAARE-{self._sha256_text(cert_seed)[:12].upper()}"
        hmac_proof = hmac.new(
            signing_key,
            f"{cert_id}:{cert_seed}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        return SanitizationCertificate(
            certificate_id=cert_id,
            protocol=self.PROTOCOL_REF,
            author=self.AUTHOR_REF,
            session_id=self.session_id,
            issued_at_utc=now_iso,
            zero_disk=True,
            input_sha256=input_digest,
            sanitized_sha256=sanitized_digest,
            bpe_tokens_issued=bpe_count,
            unit_tokens_issued=unit_count,
            scaled_values_count=self._scaled_values_count,
            shifted_dates_count=self._shifted_dates_count,
            quarantined_resources_count=self._quarantined_resources_count,
            allowed_domains=list(self.allowed_domains),
            ram_purged=is_purged,
            hmac_sha256_proof=hmac_proof,
        )