#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generador del Open Verification Package (OVP) - S.A.A.R.E. Protocol v10.0
Empaqueta la suite independiente de peritaje para Data Rooms e Inversores.
"""

import hashlib
import json
import os
import zipfile
from cryptography.hazmat.primitives import serialization

from config_paths import (
    MANIFEST_PATH,
    OVP_STAGING_DIR,
    OVP_ZIP_PATH,
    PRIVATE_KEY_PATH,
    PUBLIC_KEY_PATH,
    TOOLS_DIR,
    ensure_runtime_dirs,
)

EMBEDDED_VERIFIER_CODE = '''#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verificador matemático offline Ed25519 para recibos S.A.A.R.E."""

import json
import sys
from pathlib import Path
from cryptography.hazmat.primitives import serialization


def main():
    if len(sys.argv) != 3:
        print("Uso: python saare_verify_offline.py <recibo.json> <saare_ed25519_public.pem>")
        sys.exit(2)

    receipt = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    pub_key = serialization.load_pem_public_key(Path(sys.argv[2]).read_bytes())

    canonical_bytes = json.dumps(receipt["canonical_data"], sort_keys=True).encode("utf-8")
    sig_bytes = bytes.fromhex(receipt["signature_hex"])

    pub_key.verify(sig_bytes, canonical_bytes)
    print("[OK] Firma Ed25519 verificada matemáticamente.")


if __name__ == "__main__":
    main()
'''


def generar_vectores_de_prueba(private_key):
    test_cases = []
    sample_payloads = [
        {"model": "saare-v10", "prompt": "Evaluación de secreto empresarial Ley 1/2019"},
        {"model": "saare-v10", "prompt": "Intercepción L7 AST injection test - FAIL_CLOSED"},
    ]

    for idx, payload in enumerate(sample_payloads):
        payload_str = json.dumps(payload, sort_keys=True)
        payload_digest = hashlib.sha256(payload_str.encode("utf-8")).hexdigest()
        trace_id = f"TEST-VECTOR-{1000 + idx}"

        canonical_data = {
            "trace_id": trace_id,
            "timestamp_ns": 1700000000000000000 + idx,
            "nonce": f"00000000000000000000000{idx}",
            "policy_verdict": "VALIDATED" if idx == 0 else "REJECTED_L7_AST",
            "payload_digest": payload_digest,
        }
        canonical_bytes = json.dumps(canonical_data, sort_keys=True).encode("utf-8")
        signature = private_key.sign(canonical_bytes).hex()

        test_cases.append(
            {
                "test_case_id": idx + 1,
                "raw_payload": payload,
                "canonical_data": canonical_data,
                "signature_hex": signature,
            }
        )

    return test_cases


def construir_paquete():
    ensure_runtime_dirs()
    OVP_STAGING_DIR.mkdir(parents=True, exist_ok=True)

    for required in (PRIVATE_KEY_PATH, PUBLIC_KEY_PATH, MANIFEST_PATH):
        if not required.exists():
            print(f"[ERROR] Falta archivo requerido: {required}")
            return

    print("[*] Construyendo el Open Verification Package (OVP)...")

    private_key = serialization.load_pem_private_key(
        PRIVATE_KEY_PATH.read_bytes(), password=None
    )
    public_key_bytes = PUBLIC_KEY_PATH.read_bytes()

    (OVP_STAGING_DIR / "saare_ed25519_public.pem").write_bytes(public_key_bytes)

    manifest_data = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    (OVP_STAGING_DIR / "manifest.json").write_text(
        json.dumps(manifest_data, indent=4, ensure_ascii=False), encoding="utf-8"
    )

    test_vectors = generar_vectores_de_prueba(private_key)
    (OVP_STAGING_DIR / "test_vectors.json").write_text(
        json.dumps(
            {"protocol": "S.A.A.R.E. V10.0", "test_vectors": test_vectors},
            indent=4,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    readme_content = """# GUÍA DE AUDITORÍA CRIPTOGRÁFICA Y PERITAJE INDEPENDIENTE
## Protocolo S.A.A.R.E. V10.0 — Expediente MS3V-RECON-VALID-2026-ALF-0521

Este paquete contiene la suite de verificación offline para peritos judiciales y auditores.

### Contenido de la Suite:
1. `manifest.json`: Manifiesto de la Bóveda D1 con la raíz de Merkle y anclaje temporal.
2. `saare_ed25519_public.pem`: Clave pública asimétrica del nodo ejecutor S.A.A.R.E.
3. `test_vectors.json`: Casos de prueba deterministas con payloads, hashes y firmas conocidas.
4. `saare_verify_offline.py`: CLI ejecutable para verificación matemática offline.

### Instrucciones de Ejecución (Art. 326 LEC):
python saare_verify_offline.py <recibo_a_evaluar.json> saare_ed25519_public.pem
"""
    (OVP_STAGING_DIR / "README_AUDITOR_DATA_ROOM.md").write_text(
        readme_content, encoding="utf-8"
    )

    local_verifier = TOOLS_DIR / "saare_verify_offline.py"
    verify_code = (
        local_verifier.read_text(encoding="utf-8")
        if local_verifier.exists()
        else EMBEDDED_VERIFIER_CODE
    )
    (OVP_STAGING_DIR / "saare_verify_offline.py").write_text(
        verify_code, encoding="utf-8"
    )

    with zipfile.ZipFile(OVP_ZIP_PATH, "w", zipfile.ZIP_DEFLATED) as zipf:
        for root, _, files in os.walk(OVP_STAGING_DIR):
            for file in files:
                abs_file = os.path.join(root, file)
                rel_file = os.path.relpath(abs_file, OVP_STAGING_DIR)
                zipf.write(abs_file, rel_file)

    print("[ÉXITO] Open Verification Package compilado correctamente.")
    print(f"[->] Ubicación del ZIP para Data Rooms: {OVP_ZIP_PATH}")


if __name__ == "__main__":
    construir_paquete()