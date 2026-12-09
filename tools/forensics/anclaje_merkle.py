from __future__ import annotations

import hashlib
import json
from typing import Any


def sha256_hex(data: bytes | str) -> str:
    raw = data.encode("utf-8") if isinstance(data, str) else data
    return hashlib.sha256(raw).hexdigest()


def canonical_json_bytes(obj: Any) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def build_merkle_root(leaves_hashes: list[str]) -> tuple[str, list[list[str]]]:
    cleaned = [h.strip().lower() for h in leaves_hashes if isinstance(h, str) and h.strip()]
    if not cleaned:
        empty_hash = sha256_hex(b"EMPTY_MERKLE_BATCH")
        return empty_hash, [[empty_hash]]

    levels: list[list[str]] = [cleaned]
    current = cleaned[:]
    while len(current) > 1:
        if len(current) % 2 == 1:
            current.append(current[-1])
        next_level: list[str] = []
        for i in range(0, len(current), 2):
            pair_hash = sha256_hex(f"{current[i]}:{current[i + 1]}")
            next_level.append(pair_hash)
        levels.append(next_level)
        current = next_level

    return current[0], levels


def anchor_evidences(evidences: list[dict[str, Any]], tenant_id: str) -> dict[str, Any]:
    clean_tenant = tenant_id.strip().upper()
    leaf_hashes = [
        sha256_hex(canonical_json_bytes(ev))
        for ev in evidences
        if isinstance(ev, dict)
    ]
    merkle_root, levels = build_merkle_root(leaf_hashes)
    return {
        "tenantId": clean_tenant,
        "leafCount": len(leaf_hashes),
        "leafHashes": leaf_hashes,
        "merkleRoot": merkle_root,
        "treeDepth": len(levels),
    }