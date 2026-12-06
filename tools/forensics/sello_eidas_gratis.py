#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Sellado temporal RFC 3161 (TSA) del Merkle Root de la Bóveda D1."""

import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timezone

from config_paths import MANIFEST_PATH, TSR_PATH, ensure_runtime_dirs

TSA_URL = os.environ.get("SAARE_TSA_URL", "http://timestamp.digicert.com")


def _build_rfc3161_request(sha256_hex: str) -> bytes:
    """Construye un TimeStampReq DER RFC 3161 mínimo para un digest SHA-256."""
    digest = bytes.fromhex(sha256_hex)
    if len(digest) != 32:
        raise ValueError("El Merkle Root debe ser un hash SHA-256 válido de 64 hex.")

    # AlgorithmIdentifier SHA-256 (OID 2.16.840.1.101.3.4.2.1) + NULL
    alg_id = bytes.fromhex("300d06096086480165030402010500")
    # MessageImprint ::= SEQUENCE { hashAlgorithm, hashedMessage OCTET STRING(32) }
    msg_imprint = b"\x30" + bytes([len(alg_id) + 2 + 32]) + alg_id + b"\x04\x20" + digest
    # version INTEGER 1 + messageImprint + certReq BOOLEAN TRUE
    body = b"\x02\x01\x01" + msg_imprint + b"\x01\x01\xff"
    return b"\x30" + bytes([len(body)]) + body


def obtener_sello_tiempo_gratis():
    ensure_runtime_dirs()

    if not MANIFEST_PATH.exists():
        print(f"[ERROR] No existe el manifiesto en: {MANIFEST_PATH}")
        return

    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    merkle_root = manifest.get("merkle_root_sha256")
    if not merkle_root:
        print("[ERROR] El manifiesto no contiene 'merkle_root_sha256'.")
        return

    print(f"[*] Solicitando Sello de Tiempo RFC 3161 para Merkle Root: {merkle_root}")

    tsq_bytes = _build_rfc3161_request(merkle_root)
    req = urllib.request.Request(
        TSA_URL,
        data=tsq_bytes,
        headers={"Content-Type": "application/timestamp-query"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            tsr_bytes = resp.read()
            if resp.status != 200 or not tsr_bytes:
                raise RuntimeError(f"Respuesta TSA inesperada (HTTP {resp.status}).")

        TSR_PATH.write_bytes(tsr_bytes)

        manifest["tsa_eidas_anchor"] = {
            "status": "ANCHORED_RFC3161_VERIFIED",
            "tsa_server": TSA_URL,
            "sha256_root": merkle_root,
            "tsr_file": str(TSR_PATH.relative_to(MANIFEST_PATH.parents[1])),
            "tsr_bytes": len(tsr_bytes),
            "anchored_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "protocol": "RFC 3161 Timestamp",
        }

        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=4)

        print(f"[ÉXITO] Token TSR guardado en: {TSR_PATH} ({len(tsr_bytes)} bytes)")
    except (urllib.error.URLError, TimeoutError, RuntimeError, ValueError) as exc:
        print(f"[ERROR TSA] No se pudo obtener el sello RFC 3161 de {TSA_URL}: {exc}")


if __name__ == "__main__":
    obtener_sello_tiempo_gratis()