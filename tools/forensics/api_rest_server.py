from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from anclaje_merkle import anchor_evidences
from generar_ovp_package import generate_ovp_package
from generar_pdf_oficial import generate_forensic_summary_pdf


class ForensicsRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _send_json(self, status_code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        if self.path.rstrip("/") == "/health":
            self._send_json(200, {"status": "ok", "service": "saare-forensics-local"})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        try:
            data = self._read_json_body()
        except Exception as exc:
            self._send_json(400, {"error": f"JSON inválido: {exc}"})
            return

        tenant_id = str(data.get("tenantId") or data.get("tenant_id") or "").strip().upper()
        evidences = data.get("evidences") if isinstance(data.get("evidences"), list) else []
        expediente_id = str(data.get("expedienteId") or "MS3V-SGP1.0-MASTER-2026").strip()

        if not tenant_id:
            self._send_json(400, {"error": "TENANT_REQUIRED"})
            return

        path = self.path.rstrip("/")
        if path == "/api/v1/forensics/merkle":
            self._send_json(200, anchor_evidences(evidences, tenant_id))
            return

        if path == "/api/v1/forensics/ovp":
            out_path, package = generate_ovp_package(tenant_id, evidences, expediente_id)
            pdf_path = generate_forensic_summary_pdf(package)
            self._send_json(
                200,
                {
                    "ok": True,
                    "tenantId": tenant_id,
                    "merkleRoot": package["merkle"]["merkleRoot"],
                    "ovpPath": str(out_path),
                    "pdfPath": str(pdf_path),
                },
            )
            return

        self._send_json(404, {"error": "Not found"})

    def log_message(self, format: str, *args: Any) -> None:
        return


def run_server(host: str | None = None, port: int | None = None) -> None:
    bind_host = host or os.environ.get("SAARE_FORENSICS_HOST", "127.0.0.1")
    bind_port = int(port or os.environ.get("SAARE_FORENSICS_PORT", "8090"))
    server = ThreadingHTTPServer((bind_host, bind_port), ForensicsRequestHandler)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    run_server()