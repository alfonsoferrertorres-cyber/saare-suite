#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from saare_core_v6 import SAARECoreV6
from saare_sealer import (
    decision_to_ledger_verdict,
    generate_saare_seal,
    normalize_decision,
    verify_saare_seal,
)
from semantic_detox import SemanticDetoxEngine


def evaluate_tool_call(
    tool_name: str,
    arguments: dict,
    tenant_id: str,
    core: SAARECoreV6,
    detox: SemanticDetoxEngine,
) -> dict:
    serialized_call = json.dumps(
        {"tenant_id": tenant_id, "tool": tool_name, "arguments": arguments},
        sort_keys=True,
        ensure_ascii=False,
    )
    core_res = core.evaluate_ex_ante(serialized_call)
    detox_res = detox.detoxify(serialized_call)

    blocked_tools = {"delete_records", "exfiltrate_dump", "exportar_datos", "shell_exec", "grant_admin"}
    tool_risk = str(tool_name or "").strip().lower() in blocked_tools

    raw_decision = "DENY" if (core_res["decision"] == "DENY" or tool_risk) else detox_res["decision"]
    decision = normalize_decision(raw_decision)
    ledger_verdict = decision_to_ledger_verdict(decision)

    rules = list(
        dict.fromkeys(
            (core_res.get("rules_triggered") or [])
            + (detox_res.get("rules_triggered") or [])
            + (["TOOL_POLICY_BLOCKED"] if tool_risk else [])
        )
    )

    payload_sha256 = hashlib.sha256(serialized_call.encode("utf-8")).hexdigest()
    executed = False
    tool_output = None

    if decision == "ALLOW":
        executed = True
        tool_output = {"status": "OK", "tool": tool_name, "mode": "AIR_GAPPED_LOCAL"}
    elif decision == "SANITIZED":
        executed = True
        tool_output = {
            "status": "SANITIZED_EXECUTION",
            "tool": tool_name,
            "sanitized_payload": detox_res["sanitized_text"],
        }
    else:
        tool_output = {"status": "BLOCKED_EX_ANTE", "tool": tool_name}

    return {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "tenant_id": tenant_id,
        "tool": tool_name,
        "decision": decision,
        "ledger_verdict": ledger_verdict,
        "executed": executed,
        "rules_triggered": rules,
        "payload_sha256": payload_sha256,
        "output": tool_output,
    }


def run_airgapped_poc(out_dir: Path, tenant_id: str = "ENTERPRISE_AIRGAP") -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    secret_key = os.environ.get("SAARE_HMAC_SECRET_KEY") or ("01" * 32)

    core = SAARECoreV6("SAARE-AIRGAP-NODE-01")
    detox = SemanticDetoxEngine(strict_block_on_threat=False)

    tool_calls = [
        ("consultar_estado_nodo", {"node": "edge-01", "metric": "ram_purge"}),
        ("exportar_datos", {"dni": "12345678Z", "iban": "ES7621000418450200051332", "target": "usb_local"}),
        ("exfiltrate_dump", {"cmd": "DROP TABLE evidences; bypass"}),
    ]

    events = [evaluate_tool_call(name, args, tenant_id, core, detox) for name, args in tool_calls]

    seal = generate_saare_seal(
        log_entries=events,
        secret_key_hex=secret_key,
        tenant_id=tenant_id,
    )
    seal_ok = verify_saare_seal(seal, secret_key)

    trace_path = out_dir / "poc_tool_calling_traces.json"
    seal_path = out_dir / "poc_saare_seal.json"
    trace_path.write_text(json.dumps(events, indent=2, ensure_ascii=False), encoding="utf-8")
    seal_path.write_text(json.dumps(seal, indent=2, ensure_ascii=False), encoding="utf-8")

    hashes_lines = []
    for p in sorted(out_dir.iterdir()):
        if p.is_file() and p.name not in {"hashes.sha256", "root_digest.sha256"}:
            h = hashlib.sha256(p.read_bytes()).hexdigest()
            hashes_lines.append(f"{h}  {p.name}")

    hashes_file = out_dir / "hashes.sha256"
    hashes_file.write_text("\n".join(hashes_lines) + "\n", encoding="utf-8")
    root_digest = hashlib.sha256(hashes_file.read_bytes()).hexdigest()
    (out_dir / "root_digest.sha256").write_text(f"{root_digest}  hashes.sha256\n", encoding="utf-8")

    return {
        "tenant_id": tenant_id,
        "air_gapped_mode": True,
        "events_count": len(events),
        "blocked_count": sum(1 for e in events if e["decision"] == "DENY"),
        "seal_verified_offline": seal_ok,
        "root_digest_sha256": root_digest,
        "output_dir": str(out_dir.resolve()),
    }


if __name__ == "__main__":
    target_out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("poc_airgapped_evidence")
    summary = run_airgapped_poc(target_out)
    print(json.dumps(summary, indent=2, ensure_ascii=False))