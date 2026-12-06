#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generar_manual_policy_engine_l7.py
Generador del Manual de Implantación del Motor Policy Engine L7 & Resguardo Criptográfico
Integrado con la arquitectura multitenant S.A.A.R.E. (PEP L7 + Block Logic + Ed25519 + Vault DB)
"""

import hashlib
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def sanitize_tenant_id(raw_tenant: str) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    return clean if len(clean) >= 2 and "@" not in str(raw_tenant or "") else "ENTERPRISE"


def generar_manual_policy_engine_l7(
    tenant_id: str = "ENTERPRISE",
    entity_name: Optional[str] = None,
    output_dir: str = ".",
) -> Path:
    clean_tenant = sanitize_tenant_id(tenant_id)
    display_entity = (entity_name or f"NODO {clean_tenant}").strip()
    now_utc = datetime.now(timezone.utc)
    timestamp_iso = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    date_utc = now_utc.strftime("%Y-%m-%d")

    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)
    pdf_path = out_path / f"Manual_Implantacion_PolicyEngine_L7_{clean_tenant}.pdf"

    doc = SimpleDocTemplate(
        str(pdf_path),
        pagesize=letter,
        rightMargin=40,
        leftMargin=40,
        topMargin=40,
        bottomMargin=40,
    )

    styles = getSampleStyleSheet()

    # Paleta corporativa
    primary_color = colors.HexColor("#0f172a")
    accent_color = colors.HexColor("#dc2626")
    tech_blue = colors.HexColor("#2563eb")
    text_color = colors.HexColor("#334155")
    light_bg = colors.HexColor("#f8fafc")
    border_color = colors.HexColor("#cbd5e1")

    title_style = ParagraphStyle(
        "DocTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=14.5,
        leading=18.5,
        textColor=primary_color,
        spaceAfter=3,
    )

    subtitle_style = ParagraphStyle(
        "DocSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=8.5,
        leading=12,
        textColor=tech_blue,
        spaceAfter=10,
    )

    heading_style = ParagraphStyle(
        "SectionHeading",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        leading=14,
        textColor=primary_color,
        spaceBefore=8,
        spaceAfter=4,
    )

    body_style = ParagraphStyle(
        "BodyTextCustom",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8,
        leading=11.5,
        textColor=text_color,
        spaceAfter=4,
    )

    body_bold = ParagraphStyle(
        "BodyBoldCustom",
        parent=body_style,
        fontName="Helvetica-Bold",
    )

    story = []

    # --- CABECERA MULTITENANT ---
    header_data = [
        [
            Paragraph(
                f"<b>GABINETE TÉCNICO S.A.A.R.E. — {display_entity}</b><br/>"
                f"<font color='#64748b' size=7>ARQUITECTURA DE GOBERNANZA EX-ANTE, POLICY ENGINE L7 Y BÓVEDA MULTITENANT ({clean_tenant})</font>",
                body_style,
            ),
            Paragraph(
                "<b>SOP-L7-ENGINE-002</b><br/>"
                f"<font color='#64748b' size=7>TENANT: {clean_tenant}<br/>ESTADO: ACTIVO / ZERO-DISK RAM</font>",
                ParagraphStyle("RHead", parent=body_style, alignment=2),
            ),
        ]
    ]
    header_table = Table(header_data, colWidths=[320, 212])
    header_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(header_table)
    story.append(HRFlowable(width="100%", thickness=1.5, color=accent_color, spaceBefore=4, spaceAfter=8))

    # Título Principal
    story.append(
        Paragraph(
            "Manual de Implantación: Motor Policy Engine L7, Block Logic & Resguardo Criptográfico",
            title_style,
        )
    )
    story.append(
        Paragraph(
            f"Especificación Multitenant ({clean_tenant}) de Interceptación Determinista en RAM Volátil (0x00) y Firma Ed25519",
            subtitle_style,
        )
    )

    # Sección 1: Arquitectura Integrada L7 + Block Logic
    story.append(Paragraph("1. Arquitectura de Interceptación Perimetral en Capa 7 (PEP L7 & Block Logic)", heading_style))
    p1 = (
        "El motor <b>Policy Engine L7 de S.A.A.R.E.</b> (<code>policyEngineL7.py</code>) y el núcleo determinista de 5 bloques "
        "(<code>ms3v_block_logic.py</code>) operan como aduana ex-ante en la capa de aplicación antes de que cualquier prompt o "
        "llamada de herramienta alcance el modelo LLM. Toda inspección se ejecuta en búferes volátiles en RAM (<code>bytearray</code>) "
        "con sobreescritura inmediata a <code>0x00</code> en bloque <code>finally</code>, aislamiento estricto por <code>tenant_id</code> "
        "y política <b>Zero-Disk Persistence</b> sobre el payload bruto."
    )
    story.append(Paragraph(p1, body_style))
    story.append(Spacer(1, 4))

    # Sección 2: Matriz de Reglas y Acciones
    story.append(Paragraph("2. Matriz de Reglas Ex-Ante, Control Determinista y Persistencia", heading_style))

    policy_data = [
        [
            Paragraph("<b>Capa / Vector de Control</b>", body_bold),
            Paragraph("<b>Mecanismo de Filtrado y Validación</b>", body_bold),
            Paragraph("<b>Acción & Resguardo Forense</b>", body_bold),
        ],
        [
            Paragraph("<b>Inyección AST / Jailbreak</b><br/>(<code>JAILBREAK_KEYWORD</code>)", body_style),
            Paragraph(
                "Detección determinista ex-ante de patrones de escalada (<i>system override, dan mode, jailbreak</i>) y degradación a <code>LOGIC_SAFE_STATE</code>.",
                body_style,
            ),
            Paragraph(
                "<b>403 FORBIDDEN / DENY</b><br/>Firma Ed25519 + Registro en <code>evidences</code>",
                ParagraphStyle("R1", parent=body_style, textColor=accent_color, fontName="Helvetica-Bold"),
            ),
        ],
        [
            Paragraph("<b>Privacidad PII y Secretos</b><br/>(<code>PII_DNI, PII_IBAN, API_KEY</code>)", body_style),
            Paragraph(
                "Bloqueo/redacción en búfer volátil antes de inferencia externa, cálculo de <code>payload_hash</code> SHA-256 y purga de RAM a <code>0x00</code>.",
                body_style,
            ),
            Paragraph(
                "<b>REDACT / DENY</b><br/>Registro en <code>audit_logs</code> + D1 Sync",
                ParagraphStyle("R2", parent=body_style, textColor=tech_blue, fontName="Helvetica-Bold"),
            ),
        ],
        [
            Paragraph("<b>Sellado Merkle & RFC 3161</b><br/>(<code>saare_sealer.py</code>)", body_style),
            Paragraph(
                "Cálculo de raíz Merkle canónica por lote/tenant y anclaje temporal mediante TSA RFC 3161 y verificación air-gapped.",
                body_style,
            ),
            Paragraph(
                "<b>VERIFIED / CUSTODIA</b><br/>Manifiesto JSON + <code>root_digest.sha256</code>",
                ParagraphStyle("R3", parent=body_style, textColor=colors.HexColor("#16a34a"), fontName="Helvetica-Bold"),
            ),
        ],
    ]

    t_policy = Table(policy_data, colWidths=[145, 250, 137])
    t_policy.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), light_bg),
                ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("GRID", (0, 0), (-1, -1), 0.5, border_color),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    story.append(t_policy)
    story.append(Spacer(1, 6))

    # Sección 3: Estructura del Resguardo Criptográfico
    story.append(Paragraph("3. Estructura del Resguardo Criptográfico de Atestación (Audit Receipt)", heading_style))
    p3 = (
        "Cada transacción evaluada por <code>PolicyEngineL7</code> devuelve cabeceras de trazabilidad y un objeto "
        "<code>proofBundle</code> firmado asimétricamente con <b>Ed25519</b> y persistido en <code>AgnosticDatabase</code> "
        "(tablas <code>evidences</code> y <code>audit_logs</code>):"
    )
    story.append(Paragraph(p3, body_style))

    sample_digest = hashlib.sha256(f"{clean_tenant}:{timestamp_iso}".encode("utf-8")).hexdigest()
    sample_resguardo = (
        "HTTP/1.1 403 Forbidden\n"
        f"X-SAARE-Tenant: {clean_tenant}\n"
        "X-SAARE-Engine-Status: INTERCEPTED_L7\n"
        "X-SAARE-Block-Reason: PROHIBITED_PATTERN_MATCH:JAILBREAK_KEYWORD\n"
        "X-SAARE-Latency-MS: 0.840\n"
        f"X-SAARE-Payload-Hash: {sample_digest}\n"
        "X-SAARE-Signature-Alg: EdDSA-Ed25519\n"
        f"X-SAARE-Timestamp-UTC: {timestamp_iso}\n"
        "{\n"
        f'  "tenant_id": "{clean_tenant}",\n'
        '  "decision": "DENY",\n'
        '  "prompt": "[REDACTED_BY_POLICY_ENGINE_L7]",\n'
        '  "proofBundle": { "signatureAlgorithm": "EdDSA-Ed25519", "ramPurge": "0x00_CLEARED" }\n'
        "}"
    )

    t_res = Table(
        [
            [
                Paragraph(
                    f"<b>Cabecera HTTP y Resguardo JSON Emitido ({clean_tenant}):</b><br/>"
                    f"<font fontName='Courier' size=6.8>{sample_resguardo.replace(chr(10), '<br/>')}</font>",
                    body_style,
                )
            ]
        ],
        colWidths=[532],
    )
    t_res.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), light_bg),
                ("BOX", (0, 0), (-1, -1), 0.5, border_color),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(t_res)
    story.append(Spacer(1, 6))

    # Sección 4: Despliegue e Integración
    story.append(Paragraph("4. Flujo de Implantación y Operación en Producción Multitenant", heading_style))
    p4 = (
        "<b>Paso 1 (Secretos y Claves):</b> Configurar <code>SAARE_ED25519_PRIVATE_KEY_PEM</code> y <code>SAARE_HMAC_SECRET_KEY</code> en variables de entorno seguras (nunca en repositorio).<br/>"
        "<b>Paso 2 (Motor L7 & Block Logic):</b> Instanciar <code>PolicyEngineL7(tenant_id=..., vault_db=AgnosticDatabase())</code> y <code>MS3VBlockLogicEngine(tenant_id=...)</code> para validación determinista ex-ante.<br/>"
        "<b>Paso 3 (Bóveda y Sellado):</b> Sincronizar <code>saare_vault.db</code> con Cloudflare D1 (<code>CF_ACCOUNT_ID</code>, <code>CF_D1_DATABASE_ID</code>) y ejecutar <code>saare_sealer.py</code> + <code>run_timestamp_seal.ps1</code> para cierre RFC 3161."
    )
    story.append(Paragraph(p4, body_style))
    story.append(Spacer(1, 8))

    # --- BLOQUE DE CERTIFICACIÓN ---
    story.append(HRFlowable(width="100%", thickness=1, color=primary_color, spaceBefore=4, spaceAfter=8))

    sign_data = [
        [
            Paragraph(
                "<b>CERTIFICACIÓN TÉCNICA DE CONFORMIDAD S.A.A.R.E.</b><br/>"
                "Arquitectura alineada con requisitos de gobernanza ex-ante, trazabilidad auditada y aislamiento multitenant (EU AI Act / ISO 42001 / ENS).",
                body_style,
            ),
            Paragraph(
                f"<b>{display_entity}</b><br/>"
                "<i>Protocolo S.A.A.R.E. PEP L7</i><br/>"
                "Firma Asimétrica: EdDSA-Ed25519<br/>"
                f"Emisión: {date_utc} UTC",
                ParagraphStyle("SignRight", parent=body_style, fontSize=7.5, leading=10),
            ),
        ]
    ]

    t_sign = Table(sign_data, colWidths=[320, 212])
    t_sign.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, -1), light_bg),
                ("BOX", (0, 0), (-1, -1), 0.5, primary_color),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(t_sign)

    doc.build(story)
    print(f"[OK] Manual Policy Engine L7 [{clean_tenant}] generado en: {pdf_path}")
    return pdf_path


if __name__ == "__main__":
    arg_tenant = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("SAARE_TENANT_ID", "ENTERPRISE")
    arg_entity = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("SAARE_ENTITY_NAME", "")
    arg_outdir = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("SAARE_DOCS_OUT_DIR", ".")
    generar_manual_policy_engine_l7(tenant_id=arg_tenant, entity_name=arg_entity, output_dir=arg_outdir)