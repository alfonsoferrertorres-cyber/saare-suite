import os
import re
import sqlite3
import urllib.request
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional


def sanitize_tenant_id(raw_tenant: str) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    if len(clean) < 2 or "@" in str(raw_tenant or ""):
        raise ValueError("TENANT_REQUIRED: Se requiere un tenant_id válido para acceder a la base de datos.")
    return clean


class AgnosticDatabase:
    """
    Capa de persistencia multitenant unificada (SQLite WAL local + sincronización opcional Cloudflare D1).
    Esquema alineado 1:1 con 0001_agnostic_schema.sql y auditRepository.js.
    """

    def __init__(
        self,
        db_path: Optional[str] = None,
        d1_account_id: Optional[str] = None,
        d1_database_id: Optional[str] = None,
        d1_api_token: Optional[str] = None,
    ):
        self.db_path = db_path or os.environ.get("SAARE_SQLITE_PATH", "saare_vault.db")
        self.d1_account_id = (d1_account_id or os.environ.get("CF_ACCOUNT_ID", "")).strip()
        self.d1_database_id = (d1_database_id or os.environ.get("CF_D1_DATABASE_ID", "")).strip()
        self.d1_api_token = (d1_api_token or os.environ.get("CF_API_TOKEN", "")).strip()
        self._init_db()

    def _get_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_db(self) -> None:
        with self._get_connection() as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS evidences (
                    id TEXT PRIMARY KEY,
                    verdict_id TEXT NOT NULL,
                    evidence_id TEXT NOT NULL,
                    tenant_id TEXT NOT NULL,
                    decision TEXT NOT NULL,
                    payload_hash TEXT NOT NULL,
                    ed25519_signature TEXT NOT NULL,
                    tsa_token TEXT,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_evidences_tenant
                ON evidences (tenant_id, created_at DESC)
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    audit_token TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    digest TEXT NOT NULL,
                    ed25519_signature TEXT,
                    hitl_required INTEGER NOT NULL DEFAULT 0,
                    hitl_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
                    timestamp INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'VERIFIED'
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_ts
                ON audit_logs (tenant_id, timestamp DESC)
            """)
            conn.commit()

    def _replicate_to_d1(self, sql: str, params: List[Any]) -> None:
        if not (self.d1_account_id and self.d1_database_id and self.d1_api_token):
            return
        url = (
            f"https://api.cloudflare.com/client/v4/accounts/{self.d1_account_id}"
            f"/d1/database/{self.d1_database_id}/query"
        )
        payload = json.dumps({"sql": sql, "params": params}).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=payload,
            method="POST",
            headers={
                "Authorization": f"Bearer {self.d1_api_token}",
                "Content-Type": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=5):
                pass
        except Exception as err:
            print(f"[SAARE D1 Sync Warning]: {err}")

    def save_evidence(self, evidence_data: Dict[str, Any]) -> bool:
        record = dict(evidence_data or {})
        tenant_id = sanitize_tenant_id(record.get("tenant_id") or record.get("tenant") or "")
        record["tenant_id"] = tenant_id
        record.setdefault("tsa_token", None)
        if not record.get("created_at"):
            record["created_at"] = datetime.now(timezone.utc).isoformat()

        evidence_sql = """
            INSERT INTO evidences (
                id, verdict_id, evidence_id, tenant_id,
                decision, payload_hash, ed25519_signature, tsa_token, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                ed25519_signature = excluded.ed25519_signature,
                tsa_token = COALESCE(excluded.tsa_token, evidences.tsa_token)
        """
        evidence_params = [
            record["id"],
            record["verdict_id"],
            record["evidence_id"],
            tenant_id,
            record["decision"],
            record["payload_hash"],
            record["ed25519_signature"],
            record["tsa_token"],
            record["created_at"],
        ]

        ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        audit_sql = """
            INSERT INTO audit_logs (
                id, tenant_id, audit_token, provider, digest, ed25519_signature, hitl_required, hitl_status, timestamp, status
            ) VALUES (?, ?, ?, ?, ?, ?, 0, 'NOT_REQUIRED', ?, 'VERIFIED')
            ON CONFLICT(id) DO UPDATE SET
                ed25519_signature = excluded.ed25519_signature
        """
        audit_params = [
            record["id"],
            tenant_id,
            record["evidence_id"],
            record.get("provider", "SAARE_PYTHON_PEP_L7"),
            record["payload_hash"],
            record["ed25519_signature"],
            ts_ms,
        ]

        conn = self._get_connection()
        try:
            with conn:
                conn.execute(evidence_sql, evidence_params)
                conn.execute(audit_sql, audit_params)
            self._replicate_to_d1(evidence_sql, evidence_params)
            self._replicate_to_d1(audit_sql, audit_params)
            return True
        except sqlite3.Error as e:
            print(f"[SAARE Vault DB Error]: {e}")
            return False
        finally:
            conn.close()

    def get_evidence(self, evidence_id: str, tenant_id: str) -> Optional[Dict[str, Any]]:
        clean_tenant = sanitize_tenant_id(tenant_id)
        query = "SELECT * FROM evidences WHERE tenant_id = ? AND (id = ? OR evidence_id = ?)"
        conn = self._get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(query, (clean_tenant, evidence_id, evidence_id))
            row = cursor.fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def list_by_tenant(self, tenant_id: str, limit: int = 50) -> List[Dict[str, Any]]:
        clean_tenant = sanitize_tenant_id(tenant_id)
        safe_limit = min(max(int(limit), 1), 500)
        query = "SELECT * FROM evidences WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?"
        conn = self._get_connection()
        try:
            cursor = conn.cursor()
            cursor.execute(query, (clean_tenant, safe_limit))
            return [dict(row) for row in cursor.fetchall()]
        finally:
            conn.close()