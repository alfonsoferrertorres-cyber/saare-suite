from __future__ import annotations

import os
from pathlib import Path


def resolve_repo_root() -> Path:
    env_root = os.environ.get("SAARE_REPO_ROOT", "").strip()
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parents[2]


def resolve_forensics_output_dir(tenant_id: str | None = None) -> Path:
    base = Path(
        os.environ.get(
            "SAARE_FORENSICS_DIR",
            str(resolve_repo_root() / "var" / "forensics"),
        )
    ).resolve()
    target = base / tenant_id.strip().upper() if tenant_id and tenant_id.strip() else base
    target.mkdir(parents=True, exist_ok=True)
    return target