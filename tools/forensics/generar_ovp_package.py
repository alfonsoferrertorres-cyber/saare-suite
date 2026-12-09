from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from anclaje_merkle import anchor_evidences
from config_paths import resolve_forensics_output_dir
from sello_eidas_gratis import build_local_timestamp_seal


def generate_ovp_package(
    tenant_id: str,
    evidences: list[dict[str, Any]],
    expediente_id: str = "MS3V-SGP1.0-MASTER-2026",
) -> tuple[Path, dict[str, Any]]:
    clean_tenant = tenant_id.strip().upper()
    anchored = anchor_evidences(evidences, clean_tenant)
    seal = build_local_timestamp_seal(
        merkle_root=anchored["merkleRoot"],
        tenant_id=clean_tenant,
        expediente_id=expediente_id,
    )
    package = {
        "format": "SAARE-OVP-1.0",
        "tenantId": clean_tenant,
        "expedienteId": expediente_id,
        "merkle": anchored,
        "timestampSeal": seal,
        "evidences": evidences,
    }
    out_dir = resolve_forensics_output_dir(clean_tenant)
    out_path = out_dir / f"ovp_{clean_tenant.lower()}_{anchored['merkleRoot'][:12]}.json"
    out_path.write_text(json.dumps(package, indent=2, ensure_ascii=False), encoding="utf-8")
    return out_path, package