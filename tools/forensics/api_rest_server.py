#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Servidor local de consulta forense y exportación de expediente MS3V."""

import http.server
import io
import json
import os
import re
import socketserver
import sqlite3
import urllib.parse
import zipfile

from config_paths import DB_PATH, MANIFEST_PATH, PUBLIC_KEY_PATH, TSR_PATH

PORT = int(os.environ.get("SAARE_GRC_PORT", "8080"))
TRACE_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


class SAAREGrcHandler(http.server.BaseHTTPRequestHandler):
    def _send_json(self, status_code: int, payload: dict):
        body = json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)

        if parsed_url.path == "/health":
            self._send_json(200, {"status": "ok", "service": "saare-forensics-cli"})
            return

        if parsed_url.path.startswith("/v1/vault/receipts/"):
            trace_id = urllib.parse.unquote(parsed_url.path.split("/")[-1])
            if not TRACE_ID_RE.match(trace_id):
                self._send_json(400, {"error": "trace_id inválido"})
                return

            if not DB_PATH.exists():
                self._send_json(503, {"error": "Bóveda D1 no inicializada"})
                return

            conn = sqlite3.connect(DB_PATH)
            cursor = conn.cursor()
            cursor.execute(
                "SELECT trace_id, signature, canonical_json FROM boveda_d1 WHERE trace_id=?",
                (trace_id,),
            )
            row = cursor.fetchone()
            conn.close()

            if row:
                self._send_json(
                    200,
                    {
                        "trace_id": row[0],
                        "signature": row[1],
                        "canonical_data": json.loads(row[2]),
                    },
                )
            else:
                self._send_json(404, {"error": "Recibo no encontrado"})
            return

        if parsed_url.path == "/v1/vault/export":
            if not MANIFEST_PATH.exists() or not PUBLIC_KEY_PATH.exists():
                self._send_json(
                    404,
                    {"error": "Falta manifest.json o saare_ed25519_public.pem para exportar"},
                )
                return

            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zipf:
                zipf.write(MANIFEST_PATH, "manifest.json")
                zipf.write(PUBLIC_KEY_PATH, "saare_ed25519_public.pem")
                if TSR_PATH.exists():
                    zipf.write(TSR_PATH, TSR_PATH.name)

            content = buf.getvalue()
            self.send_response(200)
            self.send_header("Content-Type", "application/zip")
            self.send_header("Content-Disposition", "attachment; filename=expediente_MS3V.zip")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)
            return

        self._send_json(404, {"error": "Endpoint no encontrado"})


if __name__ == "__main__":
    print(f"[*] Servidor API REST GRC S.A.A.R.E. escuchando en http://127.0.0.1:{PORT}")
    with socketserver.TCPServer(("127.0.0.1", PORT), SAAREGrcHandler) as httpd:
        httpd.serve_forever()