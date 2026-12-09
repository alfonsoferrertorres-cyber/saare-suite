from __future__ import annotations

import datetime as dt
import hashlib
import json
from typing import Any


def build_local_timestamp_seal(
    merkle_root: str,
    tenant_id: str,
    expediente_id: str = "MS3V-SGP1.0-MASTER-2026",
) -> dict[str, Any]:
    issued_at = dt.datetime.now(dt.timezone.utc).isoformat()
    payload = {
        "tenantId": tenant_id.strip().upper(),
        "expedienteId": expediente_id.strip(),
        "merkleRoot": merkle_root.strip().lower(),
        "issuedAt": issued_at,
        "profile": "LOCAL_SHA256_ATTESTATION",
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    digest = hashlib.sha256(canonical).hexdigest()
    return {
        **payload,
        "digestSha256": digest,
        "isQualifiedEidas": False,
        "assuranceLevel": "LOCAL_ATTESTATION",
    }