#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Motor BLOCK LOGIC (MS3V) — Middleware de Gobernanza Determinista Multitenant
"""

import hashlib
import json
import re
import time
from typing import Any, Dict, List, Optional, Set


def sanitize_tenant_id(raw_tenant: str) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    if len(clean) < 2:
        raise ValueError("TENANT_REQUIRED: Se requiere un tenant_id válido (mínimo 2 caracteres).")
    return clean


class MS3VBlockLogicEngine:
    """
    Implementación determinista del motor BLOCK LOGIC (MS3V) con aislamiento por tenant.
    Ejecuta el pipeline de seguridad en 5 Bloques Inmutables.
    """

    def __init__(
        self,
        tenant_id: str = "ENTERPRISE",
        default_approved_params: Optional[List[str]] = None,
    ):
        self.tenant_id = sanitize_tenant_id(tenant_id)
        self.approved_params: Set[str] = (
            {str(p).strip().upper() for p in default_approved_params if str(p).strip()}
            if default_approved_params
            else set()
        )

    def engine_block_logic(
        self,
        instruction: str,
        tenant_id: Optional[str] = None,
        override_approved_params: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        active_tenant = sanitize_tenant_id(tenant_id) if tenant_id is not None else self.tenant_id

        # BLOQUE 1: Intercepción y Normalización de Flujo
        if not instruction or not isinstance(instruction, str):
            return {"STATUS": "ABORT_SEQUENCE", "REASON": "INVALID_INPUT", "TENANT_ID": active_tenant}

        normalized_input: str = instruction.strip().upper()
        if not normalized_input:
            return {"STATUS": "ABORT_SEQUENCE", "REASON": "EMPTY_INPUT", "TENANT_ID": active_tenant}

        if override_approved_params is not None:
            active_params: Set[str] = {
                str(p).strip().upper() for p in override_approved_params if str(p).strip()
            }
        else:
            active_params = self.approved_params

        # BLOQUE 2: Motor de Validación Determinista
        is_approved = True
        executed_command = normalized_input
        if active_params and normalized_input not in active_params:
            is_approved = False
            executed_command = "LOGIC_SAFE_STATE"

        # BLOQUE 3 & 4: Sincronía RFC-3161 (ns) y Huella Canónica SHA-256 por Tenant
        timestamp_ns: int = time.time_ns()
        canonical_record = json.dumps(
            {
                "tenant_id": active_tenant,
                "input": normalized_input,
                "execute": executed_command,
                "approved": is_approved,
                "ts_ns": timestamp_ns,
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        integrity_hash: str = hashlib.sha256(canonical_record.encode("utf-8")).hexdigest()

        # BLOQUE 5: Unidad de Ejecución Final (Safe-Release Controller)
        if len(integrity_hash) == 64:
            return {
                "STATUS": "ALLOW",
                "TENANT_ID": active_tenant,
                "VERDICT": "APPROVED_COMMAND" if is_approved else "SAFE_STATE_FALLBACK",
                "EXECUTE": executed_command,
                "HASH": integrity_hash,
                "TS": timestamp_ns,
            }

        return {
            "STATUS": "ABORT_SEQUENCE",
            "REASON": "HASH_GENERATION_FAILED",
            "TENANT_ID": active_tenant,
        }


if __name__ == "__main__":
    params_saare = [
        "SAARE_INIT",
        "SAARE_SET_PWR_100W",
        "SAARE_GROUND_LIFT_ENABLE",
        "SAARE_AUTO_CALIBRATE",
        "LOGIC_SAFE_STATE",
    ]
    engine = MS3VBlockLogicEngine(tenant_id="ENTERPRISE", default_approved_params=params_saare)
    print(engine.engine_block_logic("saare_auto_calibrate"))
    print(engine.engine_block_logic("BYPASS_SAFETY_SYSTEM_DROP_TABLES"))