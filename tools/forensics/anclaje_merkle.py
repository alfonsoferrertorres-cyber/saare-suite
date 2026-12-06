#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generador de Merkle Root desde Bóveda D1 local."""

import hashlib
import json
import sqlite3
from datetime import datetime, timezone

from config_paths import DB_PATH, MANIFEST_PATH, ensure_runtime_dirs


def generar_merkle_root():
    ensure_runtime_dirs()

    if not DB_PATH.exists():
        print(f"[ERROR] No existe la base de datos en: {DB_PATH}")
        return

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    cursor.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='boveda_d1'"
    )
    if not cursor.fetchone():
        conn.close()
        print("[ERROR] La tabla 'boveda_d1' no existe en la base de datos.")
        return

    cursor.execute("SELECT signature_hex FROM boveda_d1 ORDER BY timestamp_ns ASC")
    rows = cursor.fetchall()
    conn.close()

    if not rows:
        print("[!] La Bóveda D1 está vacía.")
        return

    hashes = [hashlib.sha256(str(r[0]).encode("utf-8")).hexdigest() for r in rows]

    while len(hashes) > 1:
        if len(hashes) % 2 != 0:
            hashes.append(hashes[-1])
        hashes = [
            hashlib.sha256((hashes[i] + hashes[i + 1]).encode("utf-8")).hexdigest()
            for i in range(0, len(hashes), 2)
        ]

    merkle_root = hashes[0]

    manifest = {}
    if MANIFEST_PATH.exists():
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            manifest = json.load(f)

    manifest.update(
        {
            "expediente": "MS3V-RECON-VALID-2026-ALF-0521",
            "merkle_root_sha256": merkle_root,
            "total_receipts": len(rows),
            "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "status": "READY_FOR_SAFE_CREATIVE_ANCHOR",
        }
    )

    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=4)

    print(f"[ÉXITO] Merkle Root generado para {len(rows)} recibo(s): {merkle_root}")
    print(f"[->] Manifiesto guardado en: {MANIFEST_PATH}")


if __name__ == "__main__":
    generar_merkle_root()