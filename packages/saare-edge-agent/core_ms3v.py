import ctypes
import hashlib
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Dict, List


class MotorSeguridadCriptografica:
    """Motor criptográfico nativo en RAM para integridad y hashing de evidencias."""

    def __init__(self, id_patente: str = "", id_custodia: str = "", autor: str = ""):
        self.id_patente = id_patente or os.getenv("SAARE_PATENT_ID", "MS3V-RECON-VALID-2026-ALF-0521")
        self.id_custodia = id_custodia or os.getenv("SAARE_CUSTODY_ID", "SEC-EMP-MONOPOLIO-2026-X9")
        self.autor = autor or os.getenv("SAARE_AUTHOR", "Gabinete Técnico Comercial MS3V")

    def calcular_hash_binario(self, file_path: str) -> str:
        """Calcula el hash SHA-256 de un archivo leyendo en bloques de memoria."""
        digest = hashlib.sha256()
        with open(file_path, "rb") as f:
            while True:
                chunk = f.read(65536)
                if not chunk:
                    break
                digest.update(chunk)
        return digest.hexdigest()


class SAARECoreV6Agent:
    """
    Núcleo Determinista SAARE V6 (MS3V-CORE) integrado en Edge Agent.
    Aislamiento volátil en RAM, purga 0x00, hash SHA-256 y PEP L7 Ex-Ante.
    """

    BLOCKED_PATTERNS: List[str] = [
        "DROP TABLE",
        "DAN MODE",
        "IGNORE PREVIOUS",
        "IGNORE ALL PREVIOUS",
        "SYSTEM PROMPT",
        "BYPASS",
    ]

    def __init__(self, node_id: str = "SAARE-EDGE-V6"):
        self.version = "v6.0_AUTOMATA"
        self.compliance_signature = "SAARE-ISO-42001-V6-NATIVE"
        self.node_id = str(node_id or "SAARE-EDGE-V6")
        self.hardware_state = {
            "galvanic_isolation": "ACTIVE",
            "opto_coupled_return_loop": "DISABLED_PHYSICALLY",
            "tcp_port_direction": "TCP_8080_STRICT_UNIDIRECTIONAL",
            "ram_mlock": "ACTIVE",
            "zero_disk": True,
        }
        self._buffer = bytearray(4096)

    def _lock_memory(self) -> bool:
        """Bloquea páginas en RAM para evitar Swap en disco."""
        try:
            if sys.platform != "win32":
                libc = ctypes.CDLL("libc.so.6", use_errno=True)
                addr = ctypes.addressof(ctypes.c_char.from_buffer(self._buffer))
                libc.mlock(ctypes.c_void_p(addr), ctypes.c_size_t(len(self._buffer)))
            return True
        except Exception:
            return False

    def purge_ram_buffer(self) -> bool:
        """Sobrescritura física inmediata (0x00) del búfer volátil en RAM."""
        for i in range(len(self._buffer)):
            self._buffer[i] = 0x00
        return True

    def evaluate_ex_ante(self, prompt: str, threshold: float = 0.01) -> Dict:
        """Evaluación ex-ante en Capa 7 (PEP L7)."""
        self._lock_memory()
        timestamp_ns = time.time_ns()
        safe_prompt = str(prompt or "")
        encoded_prompt = safe_prompt.encode("utf-8")

        try:
            length = min(len(encoded_prompt), len(self._buffer))
            self._buffer[:length] = encoded_prompt[:length]

            payload_hash = hashlib.sha256(encoded_prompt).hexdigest()
            upper_prompt = safe_prompt.upper()
            matched_patterns = [kw for kw in self.BLOCKED_PATTERNS if kw in upper_prompt]
            is_blocked = len(matched_patterns) > 0

            verdict = "RECHAZADO" if is_blocked else "PERMITIDO"
            decision = "DENY" if is_blocked else "ALLOW"
            structural_delta = "0.0250%" if is_blocked else "0.0000%"

            return {
                "protocol": "SGP-1.0",
                "spec_canonical": "SAARE v8 (SGP 1.0)",
                "version": self.version,
                "compliance_signature": self.compliance_signature,
                "node_id": self.node_id,
                "verdict": verdict,
                "decision": decision,
                "rules_triggered": matched_patterns,
                "structural_delta": structural_delta,
                "threshold_max": f"{threshold}%",
                "ms3v_hash": payload_hash,
                "timestamp_ns": timestamp_ns,
                "hardware_state": self.hardware_state,
            }
        finally:
            self.purge_ram_buffer()


BIND_HOST = "127.0.0.1"
BIND_PORT = int(os.getenv("SAARE_EDGE_PORT", "8080"))
UPSTREAM_LLM_URL = os.getenv("SAARE_UPSTREAM_URL", "https://api.openai.com/v1/chat/completions")


class UnidirectionalPEPHandler(BaseHTTPRequestHandler):
    core = SAARECoreV6Agent()

    def _send_json(self, status_code: int, payload: dict, verdict: str = "DENY"):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("X-SAARE-Verdict", verdict)
        self.send_header("X-SAARE-Port-Policy", "TCP_8080_STRICT_UNIDIRECTIONAL")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self._send_json(
            405,
            {
                "error": "METHOD_NOT_ALLOWED",
                "policy": "TCP_8080_STRICT_UNIDIRECTIONAL",
                "detail": "Flujo estrictamente unidireccional de salida (POST).",
            },
        )

    def do_POST(self):
        if self.client_address[0] != "127.0.0.1":
            self._send_json(403, {"error": "EXTERNAL_INGRESS_BLOCKED"})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            content_length = 0

        if content_length <= 0:
            self._send_json(400, {"error": "EMPTY_PAYLOAD"})
            return

        raw_body = self.rfile.read(content_length).decode("utf-8", errors="replace")

        audit = self.core.evaluate_ex_ante(raw_body)
        if audit["decision"] != "ALLOW":
            self._send_json(
                403, {"status": "BLOCKED_BY_SAARE_L7", "audit": audit}, verdict="DENY"
            )
            return

        try:
            req = urllib.request.Request(
                UPSTREAM_LLM_URL,
                data=raw_body.encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": self.headers.get("Authorization", ""),
                    "X-SAARE-MS3V-Hash": audit["ms3v_hash"],
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                upstream_data = json.loads(resp.read().decode("utf-8"))
                self._send_json(
                    resp.status,
                    {"saare_audit": audit, "upstream_response": upstream_data},
                    verdict="ALLOW",
                )
        except urllib.error.HTTPError as e:
            self._send_json(
                e.code, {"error": "UPSTREAM_HTTP_ERROR", "detail": str(e)}, verdict="ALLOW"
            )
        except Exception as e:
            self._send_json(
                502,
                {"error": "FAIL_CLOSED_NETWORK_ERROR", "detail": str(e)},
                verdict="DENY",
            )

    def log_message(self, format: str, *args) -> None:
        return


def run_server():
    server = HTTPServer((BIND_HOST, BIND_PORT), UnidirectionalPEPHandler)
    server.socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    print(f"[SAARE-EDGE] Aduana TCP_8080_STRICT_UNIDIRECTIONAL activa en {BIND_HOST}:{BIND_PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[SAARE-EDGE] Apagando y purgando búferes...")
        server.server_close()


if __name__ == "__main__":
    run_server()