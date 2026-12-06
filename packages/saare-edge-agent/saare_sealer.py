import hashlib
import hmac
import json
import os
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple


def normalize_decision(decision: Any) -> str:
    val = str(decision or "").strip().upper()
    if val in {"DENY", "BLOCK", "BLOCKED", "RECHAZADO", "REJECTED"}:
        return "DENY"
    if val in {"SANITIZED", "REDACT", "REDACTED"}:
        return "SANITIZED"
    return "ALLOW"


def decision_to_ledger_verdict(decision: Any) -> str:
    norm = normalize_decision(decision)
    return "RECHAZADO" if norm == "DENY" else "VALIDADO"


def _canonical_entry_bytes(entry: Any) -> bytes:
    if isinstance(entry, (dict, list)):
        serialized = json.dumps(
            entry, sort_keys=True, separators=(",", ":"), ensure_ascii=False
        )
        return serialized.encode("utf-8")
    return str(entry).encode("utf-8")


def _parse_secret_bytes(raw_secret: Any) -> bytes:
    raw = str(raw_secret or "").strip()
    if not raw:
        raise ValueError("Clave secreta vacía.")
    if len(raw) == 64 and all(c in "0123456789abcdefABCDEF" for c in raw):
        return bytes.fromhex(raw)
    return raw.encode("utf-8")


def _sanitize_tenant(raw_tenant: Any) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    return clean if len(clean) >= 2 else "DEFAULT_TENANT"


def compute_merkle_root_hex(log_entries: List[Any]) -> str:
    if not log_entries:
        return hashlib.sha256(b"").hexdigest()

    current_level = [
        hashlib.sha256(_canonical_entry_bytes(entry)).digest()
        for entry in log_entries
    ]

    while len(current_level) > 1:
        next_level = []
        for idx in range(0, len(current_level), 2):
            left = current_level[idx]
            right = current_level[idx + 1] if idx + 1 < len(current_level) else left
            combined = hashlib.sha256(left + right).digest()
            next_level.append(combined)
        current_level = next_level

    return current_level[0].hex()


def _resolve_secret_bytes(
    secret_key_hex: Optional[str] = None,
) -> Tuple[bytes, str, str, bool]:
    env_secret = os.environ.get("SAARE_HMAC_SECRET_KEY", "").strip()
    if secret_key_hex is not None and str(secret_key_hex).strip():
        secret_bytes = _parse_secret_bytes(secret_key_hex)
        key_source = "EXPLICIT_ARGUMENT"
        is_ephemeral = False
    elif env_secret:
        secret_bytes = _parse_secret_bytes(env_secret)
        key_source = "ENV:SAARE_HMAC_SECRET_KEY"
        is_ephemeral = False
    else:
        secret_bytes = secrets.token_bytes(32)
        key_source = "EPHEMERAL_RUNTIME_32B"
        is_ephemeral = True
        print(
            "[!] Aviso: SAARE_HMAC_SECRET_KEY no definida. Sello firmado con clave efimera no persistente."
        )

    key_id = hashlib.sha256(secret_bytes).hexdigest()[:16]
    return secret_bytes, key_source, key_id, is_ephemeral


def generate_saare_seal(
    log_entries: List[Any],
    secret_key_hex: Optional[str] = None,
    dossier_id: Optional[str] = None,
    audit_order: Optional[str] = None,
    tenant_id: Optional[str] = None,
) -> Dict[str, Any]:
    print("[*] Ejecutando motor criptografico nativo S.A.A.R.E. MS3V...")

    secret_bytes, key_source, key_id, is_ephemeral = _resolve_secret_bytes(
        secret_key_hex
    )
    root_merkle = compute_merkle_root_hex(log_entries)
    signature_hex = hmac.new(
        secret_bytes,
        bytes.fromhex(root_merkle),
        hashlib.sha256,
    ).hexdigest()

    raw_dossier = (
        str(dossier_id).strip()
        if dossier_id
        else os.environ.get("SAARE_DOSSIER_ID", "MS3V-RECON-VALID-2026-ALF-0521").strip()
    )
    raw_order = (
        str(audit_order).strip()
        if audit_order
        else os.environ.get("SAARE_AUDIT_ORDER", "SEC-EMP-MONOPOLIO-2026-X9").strip()
    )
    raw_tenant = (
        str(tenant_id).strip()
        if tenant_id
        else os.environ.get("SAARE_TENANT_ID", "DEFAULT_TENANT").strip()
    )

    return {
        "tenant_id": _sanitize_tenant(raw_tenant),
        "expediente": raw_dossier,
        "orden_auditoria": raw_order,
        "timestamp_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "estado": "EFIMERO_NO_VERIFICABLE_EXTERNO" if is_ephemeral else "INTEGRO_VERIFICABLE",
        "algoritmo_firma": "HMAC-SHA256",
        "key_id": key_id,
        "key_id_sha256_prefix": key_id,
        "key_source": key_source,
        "entries_count": len(log_entries) if log_entries else 0,
        "root_merkle_bound": root_merkle,
        "firma_digital_hex": signature_hex,
        "capa_ejecucion": "L7 (Application Layer Interception)",
        "criterio_ram": "Zero-Retention Payload en inspeccion ex-ante",
        "conformidad_normativa": [
            "SAARE v8 (SGP 1.0)",
            "ISO/IEC 42001:2023",
            "EU AI Act Art. 12/15",
            "Arts. 281 y 326 LEC",
        ],
    }


def verify_saare_seal(
    seal_certificate: Dict[str, Any], secret_key_hex_or_str: Any
) -> bool:
    if not isinstance(seal_certificate, dict):
        return False
    root_merkle = str(seal_certificate.get("root_merkle_bound", "") or "").strip()
    expected_sig = str(seal_certificate.get("firma_digital_hex", "") or "").strip()
    if not root_merkle or not expected_sig:
        return False

    try:
        secret_bytes = _parse_secret_bytes(secret_key_hex_or_str)
        merkle_bytes = bytes.fromhex(root_merkle)
    except ValueError:
        return False

    computed_sig = hmac.new(
        secret_bytes,
        merkle_bytes,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(computed_sig.lower(), expected_sig.lower())


if __name__ == "__main__":
    sample_telemetry = [
        "EVENT: L7_PEP_VALIDATE_PASS - Schema Check OK",
        "EVENT: ZERO_RETENTION_PURGE - Payload wiped from RAM in 1.16ms",
    ]

    certificado = generate_saare_seal(sample_telemetry)
    output_dir = os.environ.get("SAARE_EVIDENCE_DIR", "10_EVIDENCIAS")
    output_path = os.path.join(output_dir, "certificado_integridad_saare.json")
    os.makedirs(output_dir, exist_ok=True)

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(certificado, f, indent=4, ensure_ascii=False)

    print(f"\n[OK] Sello generado en: {output_path}")
    print(json.dumps(certificado, indent=4, ensure_ascii=False))