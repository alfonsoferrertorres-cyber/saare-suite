from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Any
from urllib import request

from config_paths import resolve_forensics_output_dir


def compute_artifact_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with file_path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sync_registration_manifest(
    artifact_path: Path,
    title: str,
    author: str,
    endpoint_url: str | None = None,
    api_key: str | None = None,
) -> dict[str, Any]:
    digest = compute_artifact_sha256(artifact_path)
    manifest = {
        "title": title,
        "author": author,
        "fileName": artifact_path.name,
        "sha256": digest,
        "registryTarget": "SAFE_CREATIVE",
    }

    target_url = (endpoint_url or os.environ.get("SAFE_CREATIVE_WEBHOOK_URL", "")).strip()
    token = (api_key or os.environ.get("SAFE_CREATIVE_API_KEY", "")).strip()

    remote_status = "LOCAL_ONLY"
    remote_response: Any = None

    if target_url:
        req = request.Request(
            target_url,
            data=json.dumps(manifest).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                **({"Authorization": f"Bearer {token}"} if token else {}),
            },
            method="POST",
        )
        with request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            remote_status = f"HTTP_{resp.status}"
            try:
                remote_response = json.loads(raw)
            except json.JSONDecodeError:
                remote_response = raw

    out_dir = resolve_forensics_output_dir()
    receipt_path = out_dir / f"safe_creative_{digest[:12]}.json"
    receipt = {
        **manifest,
        "status": remote_status,
        "remoteResponse": remote_response,
    }
    receipt_path.write_text(json.dumps(receipt, indent=2, ensure_ascii=False), encoding="utf-8")
    return receipt