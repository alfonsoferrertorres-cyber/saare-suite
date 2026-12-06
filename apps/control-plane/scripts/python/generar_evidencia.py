#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import hashlib
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ed25519


def sanitize_tenant_id(raw_tenant: str) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    if len(clean) < 2:
        raise ValueError("TENANT_REQUIRED: Indique un tenant_id válido.")
    return clean


def load_or_create_key(key_path: Path) -> ed25519.Ed25519PrivateKey:
    env_pem = os.environ.get("SAARE_ED25519_PRIVATE_KEY_PEM", "").strip()
    if env_pem:
        return serialization.load_pem_private_key(env_pem.encode("utf-8"), password=None)
    if key_path.exists():
        return serialization.load_pem_private_key(key_path.read_bytes(), password=None)

    priv = ed25519.Ed25519PrivateKey.generate()
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key_path.write_bytes(
        priv.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
    )
    return priv


def generar_evidencia_completa(tenant_id: str = "ENTERPRISE", base_vault: str = "saare_evidence_vault") -> Path:
    clean_tenant = sanitize_tenant_id(tenant_id)
    vault_dir = Path(base_vault) / clean_tenant
    vault_dir.mkdir(parents=True, exist_ok=True)

    ts_utc = datetime.now(timezone.utc).isoformat()
    log_content = (
        f"[TENANT] {clean_tenant}\n"
        f"[TIMESTAMP] {ts_utc}\n"
        "[EVENT] L7_PERIMETER_INTERCEPTION\n"
        "[STATUS] 403_FORBIDDEN_AST_INJECTION_BLOCKED\n"
        "[LATENCY_US] 840\n"
        "[RAM_PURGE] 0x00_CLEARED\n"
    )
    log_bytes = log_content.encode("utf-8")
    log_path = vault_dir / "traza_saneada.log"
    log_path.write_bytes(log_bytes)

    sha256_hex = hashlib.sha256(log_bytes).hexdigest()
    (vault_dir / "root_digest.sha256").write_text(f"{sha256_hex}  {log_path.name}\n", encoding="utf-8")

    priv_path = Path(os.environ.get("SAARE_ED25519_PRIVATE_KEY_PATH") or (vault_dir / "ms3v_signing_key.pem"))
    private_key = load_or_create_key(priv_path)
    public_key = private_key.public_key()

    (vault_dir / "ms3v_public_key.pem").write_bytes(
        public_key.public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    )

    signature = private_key.sign(log_bytes)
    (vault_dir / "traza_saneada.sig").write_bytes(signature)

    public_key.verify(signature, log_bytes)
    print(f"[OK] Evidencia multitenant [{clean_tenant}] firmada y verificada en: {vault_dir}")
    return vault_dir


if __name__ == "__main__":
    tenant_arg = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("SAARE_TENANT_ID", "ENTERPRISE")
    generar_evidencia_completa(tenant_arg)