from __future__ import annotations

from pathlib import Path
from typing import Any

from config_paths import resolve_forensics_output_dir


def _escape_pdf_text(text: str) -> str:
    safe = "".join(ch if 32 <= ord(ch) <= 126 else "?" for ch in text)
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def generate_forensic_summary_pdf(package: dict[str, Any], filename: str | None = None) -> Path:
    tenant_id = str(package.get("tenantId", "TENANT")).strip().upper()
    expediente_id = str(package.get("expedienteId", "MS3V-SGP1.0-MASTER-2026")).strip()
    merkle_root = str(package.get("merkle", {}).get("merkleRoot", ""))
    leaf_count = int(package.get("merkle", {}).get("leafCount", 0))
    issued_at = str(package.get("timestampSeal", {}).get("issuedAt", ""))

    lines = [
        "INFORME FORENSE S.A.A.R.E. CAPA 7",
        f"Organismo / Tenant: {tenant_id}",
        f"Expediente: {expediente_id}",
        f"Registros en lote: {leaf_count}",
        f"Merkle Root (SHA-256): {merkle_root}",
        f"Fecha emision UTC: {issued_at}",
    ]

    content_ops = ["BT", "/F1 11 Tf", "50 760 Td", "16 TL"]
    for idx, line in enumerate(lines):
        if idx > 0:
            content_ops.append("T*")
        content_ops.append(f"({_escape_pdf_text(line)}) Tj")
    content_ops.append("ET")
    stream_bytes = ("\n".join(content_ops) + "\n").encode("latin-1", errors="replace")

    obj1 = b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
    obj2 = b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"
    obj3 = (
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
    )
    obj4 = b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
    obj5 = (
        f"5 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
        + stream_bytes
        + b"endstream\nendobj\n"
    )

    header = b"%PDF-1.4\n"
    objects = [obj1, obj2, obj3, obj4, obj5]
    offsets: list[int] = []
    cursor = len(header)
    for obj in objects:
        offsets.append(cursor)
        cursor += len(obj)

    xref_start = cursor
    xref_lines = [f"xref\n0 {len(objects) + 1}\n", "0000000000 65535 f \n"]
    for off in offsets:
        xref_lines.append(f"{off:010d} 00000 n \n")
    trailer = (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_start}\n%%EOF\n"
    ).encode("latin-1")

    pdf_bytes = header + b"".join(objects) + "".join(xref_lines).encode("latin-1") + trailer
    out_dir = resolve_forensics_output_dir(tenant_id)
    out_name = filename or f"informe_forense_{tenant_id.lower()}_{merkle_root[:10] or 'lote'}.pdf"
    out_path = out_dir / out_name
    out_path.write_bytes(pdf_bytes)
    return out_path