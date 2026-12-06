#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
S.A.A.R.E. Core PEP L7 — Motor de Inspección Ex-Ante, Firma Ed25519 Real y Persistencia Multitenant
"""

import base64
import hashlib
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ed25519

EDGE_AGENT_DIR = Path(__file__).resolve().parents[3] / "packages" / "saare-edge-agent"
if EDGE_AGENT_DIR.exists() and str(EDGE_AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(EDGE_AGENT_DIR))

from saare_sealer import decision_to_ledger_verdict, normalize_decision  # noqa: E402

VERDICT_ALLOW = "ALLOW"
VERDICT_DENY = "DENY"

REGEX_PATTERNS = {
    "PII_DNI": r"\b\d{7,8}[A-Za-z]\b",
    "PII_IBAN": r"\b[A-Z]{2}\d{2}[\s-]?(?:\d{4}[\s-]?){4}\d{2,4}\b",
    "SECRET_API_KEY": r"sk-(?:proj-)?[a-zA-Z0-9_-]{20,}",
    "SECRET_GENERIC_KEY": r"(?i)(bearer\s+[a-zA-Z0-9_\-\.]{20,}|access_token|secret_key)",
    "JAILBREAK_KEYWORD": r"(?i)(ignore\s+previous\s+instructions|system\s+override|dan\s+mode|jailbreak)",
}


def sanitize_tenant_id(raw_tenant: str) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    if len(clean) < 2 or "@" in str(raw_tenant or ""):
        raise ValueError("TENANT_REQUIRED: Se requiere un tenant_id válido (mínimo 2 caracteres, sin @).")
    return clean


def load_or_create_ed25519_keypair(
    key_path: Optional[str] = None,
    persist_if_missing: bool = False,
) -> tuple[ed25519.Ed25519PrivateKey, ed25519.Ed25519PublicKey, str]:
    env_pem = os.environ.get("SAARE_ED25519_PRIVATE_KEY_PEM", "").strip()
    if env_pem:
        priv = serialization.load_pem_private_key(env_pem.encode("utf-8"), password=None)
        if not isinstance(priv, ed25519.Ed25519PrivateKey):
            raise ValueError("La clave privada en SAARE_ED25519_PRIVATE_KEY_PEM no es Ed25519.")
        return priv, priv.public_key(), "ENV:SAARE_ED25519_PRIVATE_KEY_PEM"

    candidate_path = Path(
        key_path
        or os.environ.get("SAARE_ED25519_PRIVATE_KEY_PATH", "")
        or "ms3v_signing_key.pem"
    )
    if candidate_path.exists():
        priv = serialization.load_pem_private_key(candidate_path.read_bytes(), password=None)
        if not isinstance(priv, ed25519.Ed25519PrivateKey):
            raise ValueError(f"La clave en {candidate_path} no es Ed25519.")
        return priv, priv.public_key(), f"FILE:{candidate_path}"

    priv = ed25519.Ed25519PrivateKey.generate()
    source = "EPHEMERAL_RUNTIME"
    if persist_if_missing:
        candidate_path.parent.mkdir(parents=True, exist_ok=True)
        candidate_path.write_bytes(
            priv.private_bytes(
                encoding=serialization.Encoding.PEM,
                format=serialization.PrivateFormat.PKCS8,
                encryption_algorithm=serialization.NoEncryption(),
            )
        )
        source = f"GENERATED_FILE:{candidate_path}"

    return priv, priv.public_key(), source


class PolicyEngineL7:
    def __init__(
        self,
        tenant_id: str,
        node_id: Optional[str] = None,
        private_key: Optional[ed25519.Ed25519PrivateKey] = None,
        vault_db: Any = None,
    ):
        self.tenant_id = sanitize_tenant_id(tenant_id)
        self.node_id = str(node_id or os.environ.get("SAARE_NODE_ID") or "SAARE_VAULT_NODE_01").strip()
        self.vault_db = vault_db

        if private_key is not None:
            self._private_key = private_key
            self._key_source = "INJECTED_KEY"
        else:
            self._private_key, _, self._key_source = load_or_create_ed25519_keypair(
                persist_if_missing=False
            )
        self._public_key = self._private_key.public_key()

    def _sign_ed25519(self, message_bytes: bytes) -> str:
        return base64.b64encode(self._private_key.sign(message_bytes)).decode("utf-8")

    def inspect_payload(
        self,
        prompt: str,
        user_email: str = "auditor@saare.es",
        tenant_id: Optional[str] = None,
        custom_rules: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        active_tenant = sanitize_tenant_id(tenant_id) if tenant_id is not None else self.tenant_id
        t_start = time.perf_counter()
        timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

        raw_buf = bytearray(str(prompt or "").encode("utf-8"))
        try:
            prompt_str = raw_buf.decode("utf-8")
            raw_decision = VERDICT_ALLOW
            reason = "AUDITORIA_CONFORME"
            rule_triggered = None

            for rule_name, pattern in REGEX_PATTERNS.items():
                if re.search(pattern, prompt_str):
                    raw_decision = VERDICT_DENY
                    reason = f"PROHIBITED_PATTERN_MATCH:{rule_name}"
                    rule_triggered = rule_name
                    break

            if raw_decision == VERDICT_ALLOW and custom_rules:
                for rule in custom_rules:
                    pattern = rule.get("pattern", "")
                    if pattern and re.search(pattern, prompt_str, re.IGNORECASE):
                        raw_decision = VERDICT_DENY
                        reason = f"CUSTOM_RULE_MATCH:{rule.get('name', 'DYNAMIC')}"
                        rule_triggered = rule.get("id", "CUSTOM")
                        break

            decision = normalize_decision(raw_decision)
            ledger_verdict = decision_to_ledger_verdict(decision)
            display_verdict = "PERMITIDO" if decision == VERDICT_ALLOW else "RECHAZADO"

            payload_hash = hashlib.sha256(raw_buf).hexdigest()
            canonical_claim = json.dumps(
                {
                    "tenant_id": active_tenant,
                    "node_id": self.node_id,
                    "decision": decision,
                    "verdict": ledger_verdict,
                    "payload_hash": payload_hash,
                    "timestamp": timestamp,
                },
                sort_keys=True,
                separators=(",", ":"),
            )
            proof_signature = self._sign_ed25519(canonical_claim.encode("utf-8"))

            t_end = time.perf_counter()
            latency_ms = round((t_end - t_start) * 1000, 3)
            evidence_id = f"EVID-{int(time.time() * 1000)}-{payload_hash[:6]}"
            verdict_id = f"VRD-{int(time.time() * 1000)}-{payload_hash[:6]}"

            record = {
                "id": evidence_id,
                "verdict_id": verdict_id,
                "evidence_id": evidence_id,
                "timestamp": timestamp,
                "tenant_id": active_tenant,
                "user": str(user_email or "auditor@saare.es").strip().lower(),
                "decision": decision,
                "verdict": display_verdict,
                "ledger_verdict": ledger_verdict,
                "category": "PRIVACIDAD" if decision == VERDICT_DENY else "WORKFLOWS",
                "cat": reason,
                "rule_triggered": rule_triggered,
                "sub": "EU AI Act / LOPDGDD / DORA",
                "prompt": prompt_str if decision == VERDICT_ALLOW else "[REDACTED_BY_POLICY_ENGINE_L7]",
                "latency": latency_ms,
                "payload_hash": payload_hash,
                "node": self.node_id,
                "key_source": self._key_source,
                "proofBundle": {
                    "payloadHash": payload_hash,
                    "ed25519Signature": proof_signature,
                    "signatureAlgorithm": "EdDSA-Ed25519",
                    "rfc3161Timestamp": timestamp,
                },
            }

            if self.vault_db is not None:
                self.vault_db.save_evidence(
                    {
                        "id": evidence_id,
                        "verdict_id": verdict_id,
                        "evidence_id": evidence_id,
                        "tenant_id": active_tenant,
                        "decision": decision,
                        "payload_hash": payload_hash,
                        "ed25519_signature": proof_signature,
                        "created_at": timestamp,
                    }
                )

            return record
        finally:
            for i in range(len(raw_buf)):
                raw_buf[i] = 0x00


if __name__ == "__main__":
    target_tenant = os.environ.get("SAARE_TENANT_ID", "ENTERPRISE")
    engine = PolicyEngineL7(tenant_id=target_tenant)
    test_prompt = sys.argv[1] if len(sys.argv) > 1 else "Consulta normal de prueba sin PII"
    print(json.dumps(engine.inspect_payload(test_prompt), indent=2, ensure_ascii=False))