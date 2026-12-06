import json
import os
import sys
from pathlib import Path

EDGE_AGENT_DIR = Path(__file__).resolve().parents[3] / "packages" / "saare-edge-agent"
if EDGE_AGENT_DIR.exists() and str(EDGE_AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(EDGE_AGENT_DIR))

from saare_sealer import (  # noqa: E402,F401
    compute_merkle_root_hex,
    decision_to_ledger_verdict,
    generate_saare_seal,
    normalize_decision,
    verify_saare_seal,
)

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