#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Generador de Documento PDF Oficial S.A.A.R.E. V10.0 / SGP 1.0
Diseño y Formato V4 con Membrete Institucional Gabinete Técnico Comercial MS3V
Expediente Master: MS3V-RECON-VALID-2026-ALF-0521
"""

from pathlib import Path
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from config_paths import PDF_MANUAL_PATH, ensure_runtime_dirs


class NumberedCanvasV4(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, page_count):
        self.saveState()

        self.setFont("Helvetica-Bold", 8)
        self.setFillColor(colors.HexColor("#0F172A"))
        self.drawString(
            36,
            812,
            "GABINETE TÉCNICO COMERCIAL MS3V | AUDITORÍA FORENSE Y GOBERNANZA DE IA",
        )

        self.setFont("Helvetica", 7)
        self.setFillColor(colors.HexColor("#475569"))
        self.drawString(
            36,
            802,
            "REF: ENCARGO-AUDIT-CORE-2026 | EXPEDIENTE MASTER: MS3V-RECON-VALID-2026-ALF-0521",
        )

        self.setStrokeColor(colors.HexColor("#0F172A"))
        self.setLineWidth(1.2)
        self.line(36, 796, 559, 796)

        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.6)
        self.line(36, 45, 559, 45)

        self.setFont("Helvetica-Bold", 7)
        self.setFillColor(colors.HexColor("#0F172A"))
        self.drawString(36, 32, "Protocolo S.A.A.R.E. SGP 1.0/v10.0 - Documento Confidencial")

        self.setFont("Helvetica", 7)
        self.setFillColor(colors.HexColor("#64748B"))
        self.drawString(230, 32, "| Titular Exclusivo: Alfonso Ferrer Torres (NIF: 48553065L)")

        self.drawRightString(559, 32, f"Página {self._pageNumber} de {page_count}")
        self.restoreState()


def construir_pdf_saare_v4(filename_output: Path = PDF_MANUAL_PATH):
    ensure_runtime_dirs()
    output_path = Path(filename_output)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    doc = SimpleDocTemplate(
        str(output_path),
        pagesize=A4,
        leftMargin=36,
        rightMargin=36,
        topMargin=54,
        bottomMargin=54,
    )

    styles = getSampleStyleSheet()

    primary_color = colors.HexColor("#0F172A")
    secondary_color = colors.HexColor("#1E3A8A")
    accent_color = colors.HexColor("#2563EB")
    dark_neutral = colors.HexColor("#1E293B")
    bg_box = colors.HexColor("#F8FAFC")
    border_box = colors.HexColor("#E2E8F0")

    style_title = ParagraphStyle(
        "DocTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=18,
        leading=22,
        textColor=primary_color,
        spaceAfter=4,
    )
    style_subtitle = ParagraphStyle(
        "DocSubTitle",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=11,
        leading=14,
        textColor=accent_color,
        spaceAfter=12,
    )
    style_h1 = ParagraphStyle(
        "Heading1_V4",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=15,
        textColor=primary_color,
        spaceBefore=14,
        spaceAfter=6,
        keepWithNext=True,
    )
    style_h2 = ParagraphStyle(
        "Heading2_V4",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=10,
        leading=13,
        textColor=secondary_color,
        spaceBefore=10,
        spaceAfter=4,
        keepWithNext=True,
    )
    style_body = ParagraphStyle(
        "Body_V4",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=8.5,
        leading=11.5,
        textColor=dark_neutral,
        spaceAfter=6,
    )
    style_directive_box = ParagraphStyle(
        "DirectiveBox",
        parent=styles["Normal"],
        fontName="Courier",
        fontSize=7.5,
        leading=10,
        textColor=colors.HexColor("#0F172A"),
        backColor=bg_box,
        borderColor=border_box,
        borderWidth=0.8,
        borderPadding=8,
        spaceBefore=4,
        spaceAfter=8,
    )

    story = [
        Spacer(1, 10),
        Paragraph(
            "MANUAL MAESTRO Y ESPECIFICACIÓN TÉCNICA OFICIAL S.A.A.R.E. V10.0 / SGP 1.0",
            style_title,
        ),
        Paragraph(
            "Infrastructure Architecture, Governance Engine, Semantic Directives & Cryptographic WORM Vault",
            style_subtitle,
        ),
        HRFlowable(width="100%", thickness=1.5, color=primary_color, spaceAfter=10),
    ]

    metadata_data = [
        [
            Paragraph("<b>EXPEDIENTE MASTER:</b> MS3V-RECON-VALID-2026-ALF-0521", style_body),
            Paragraph("<b>REGISTRO SOFTWARE:</b> MS3V-SGP1.0-SOFTWARE-2026", style_body),
        ],
        [
            Paragraph(
                "<b>TITULAR Y CUSTODIO:</b> Alfonso Ferrer Torres (NIF: 48553065L)<br/>Autor e Inventor Exclusivo - Gabinete Técnico Comercial MS3V",
                style_body,
            ),
            Paragraph(
                "<b>DESTINATARIO / AUDITORÍA:</b> Herrero & Asociados<br/>Dept. Propiedad Industrial / Legal<br/><b>REF ENCARGO:</b> ENCARGO-AUDIT-CORE-2026",
                style_body,
            ),
        ],
        [
            Paragraph(
                "<b>CLASIFICACIÓN:</b> CONFIDENCIAL / SECRETO EMPRESARIAL (LEY 1/2019)",
                style_body,
            ),
            Paragraph("<b>ACOMPAÑAMIENTO FINANCIERO:</b> Ronda FFF / Pre-Seed", style_body),
        ],
    ]
    t_metadata = Table(metadata_data, colWidths=[260, 263])
    t_metadata.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F1F5F9")),
                ("BOX", (0, 0), (-1, -1), 1, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E2E8F0")),
                ("PADDING", (0, 0), (-1, -1), 6),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.extend([t_metadata, Spacer(1, 10)])

    story.append(Paragraph("1. Ficha Institucional, Titularidad Legal y Licenciamiento", style_h1))
    story.append(
        Paragraph(
            "El Protocolo S.A.A.R.E. (Sistema Auditable de Archivo y Registro de Evidencias) V10.0 / SGP 1.0 "
            "constituye una arquitectura de software propietario cuya titularidad originaria e invención corresponden en "
            "exclusiva a <b>Alfonso Ferrer Torres (NIF: 48553065L)</b>, operando bajo <b>Gabinete Técnico Comercial MS3V</b>. "
            "La protección de este activo intangible se articula bajo el régimen de <b>Secreto Empresarial (Ley 1/2019)</b> "
            "y la Directiva UE 2016/943, respaldado por depósitos fehacientes de custodia en Safe Creative "
            "y la arquitectura de referencia 'El Muro Absurdo' (Patente OEPM P202630603).",
            style_body,
        )
    )

    story.append(
        Paragraph("2. Fundamentos de Arquitectura L7 y Confinamiento Volátil (Zero-Disk)", style_h1)
    )
    story.append(
        Paragraph(
            "El motor S.A.A.R.E. actúa como un middleware perimetral de Capa 7 (Aplicación) que opera como "
            "Punto de Decisión de Políticas (PDP) e Intercepción Ex-Ante (PEP) entre los clientes B2B y los LLM. "
            "El procesamiento se ejecuta en memoria RAM volátil sin persistencia de cargas útiles en disco "
            "(Principio Zero-Disk), derivando únicamente metadatos canónicos y huellas criptográficas hacia la Bóveda D1.",
            style_body,
        )
    )

    bench_data = [
        [
            Paragraph("<b>Métrica de Control</b>", style_body),
            Paragraph("<b>Criterio Objetivo</b>", style_body),
            Paragraph("<b>Garantía Operativa B2B</b>", style_body),
        ],
        [
            Paragraph("Intercepción Ex-Ante L7", style_body),
            Paragraph("Evaluación previa a inferencia", style_body),
            Paragraph("Contención antes de salida de datos", style_body),
        ],
        [
            Paragraph("Confinamiento en RAM", style_body),
            Paragraph("Zero-Disk sobre payloads", style_body),
            Paragraph("Minimización de superficie de exposición", style_body),
        ],
        [
            Paragraph("Política de Contención", style_body),
            Paragraph("Fail-Closed ante anomalías", style_body),
            Paragraph("Bloqueo determinista ante incumplimiento", style_body),
        ],
    ]
    t_bench = Table(bench_data, colWidths=[150, 180, 193])
    t_bench.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), primary_color),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("BOX", (0, 0), (-1, -1), 1, border_box),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, border_box),
                ("PADDING", (0, 0), (-1, -1), 5),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    story.extend([t_bench, Spacer(1, 8)])

    story.append(Paragraph("3. Modelo de Gobernanza Ex-Ante en 7 Dimensiones", style_h1))
    story.append(
        Paragraph(
            "Toda petición es evaluada ex-ante contra una matriz de control en 7 dimensiones:<br/>"
            "<b>D1 (Identidad):</b> Firmas asimétricas Ed25519 | <b>D2 (Acción):</b> Verbos L7 y métodos HTTP | "
            "<b>D3 (Contexto):</b> Ventana temporal e histórico | <b>D4 (Recurso):</b> URIs y Tool-Calling | "
            "<b>D5 (Datos):</b> Sanitización PII/PHI y <i>k-Anonymity</i> (k &ge; K_min) | "
            "<b>D6 (Riesgo):</b> Detección de inyecciones | <b>D7 (Política):</b> Reglas Fail-Closed.",
            style_body,
        )
    )

    story.append(Paragraph("4. Matriz de Comandos Madre Semánticos", style_h1))
    story.append(Paragraph("A. Invocación Directiva COMPLIANCE (EU AI Act & RGPD Art. 25)", style_h2))
    story.append(
        Paragraph(
            "[DIRECTIVA-EXTENSA-COMPLIANCE]<br/>"
            '"Activa el Protocolo S.A.A.R.E. v10.0 en Modo Cumplimiento Ex-Ante e Inspección L7. '
            "Intercepta la ráfaga de datos en memoria RAM volátil sin volcado a disco (Zero-Disk). "
            "Evalúa la densidad de quasi-identificadores y aplica enmascaramiento activo k-Anonymity asegurando k &gt;= K_min. "
            "Si k &lt; K_min, fuerza DENY. Tras la verificación exitosa, inserta [MS3V-COMPLIANCE-L7-OK] y deriva "
            'la traza SHA-256 a Bóveda D1. Exec_Route: --mode=COMPLIANCE --route-vault=D1."',
            style_directive_box,
        )
    )

    story.append(Paragraph("B. Invocación Directiva CUSTODIA (Notaría Digital, eIDAS & Art. 326 LEC)", style_h2))
    story.append(
        Paragraph(
            "[DIRECTIVA-EXTENSA-CUSTODIA]<br/>"
            '"Ejecuta la rutina S.A.A.R.E. de Cadena de Custodia y Notaría Digital. Genera el hash SHA-256 del payload, '
            "insértalo en el árbol Merkle local y solicita el sello de tiempo RFC 3161 firmado con Ed25519. "
            "Acredita la integridad del registro conforme a ISO/IEC 27037 y Art. 326 LEC. "
            'Registra el Root Digest en Bóveda D1. Exec_Route: --mode=CUSTODIA --audit-art326."',
            style_directive_box,
        )
    )

    story.append(Paragraph("5. Bóveda D1 WORM, Cadena de Custodia y Open Verification Package (OVP)", style_h1))
    story.append(
        Paragraph(
            "Las trazas de evidencia se anclan en la <b>Bóveda D1</b> (<code>boveda_d1.db</code>), protegida por triggers "
            "de inmutabilidad WORM. La suite incluye el <b>Open Verification Package (<code>Open_Verification_Package_MS3V.zip</code>)</b> "
            "con la clave pública Ed25519, el manifiesto con el Merkle Root, vectores de prueba y la CLI "
            "<code>saare_verify_offline.py</code> para verificación matemática offline bajo el Art. 326 de la LEC.",
            style_body,
        )
    )

    story.append(Paragraph("6. Marco Normativo y Declaración de Autenticidad", style_h1))
    norm_data = [
        [
            Paragraph("<b>Normativa / Estándar</b>", style_body),
            Paragraph("<b>Mecanismo de Acreditación S.A.A.R.E. V10.0</b>", style_body),
        ],
        [
            Paragraph("Ley 1/2019 de Secretos Empresariales", style_body),
            Paragraph("Confinamiento en RAM volátil y custodia cifrada sin exposición de código fuente.", style_body),
        ],
        [
            Paragraph("Art. 326 Ley Enjuiciamiento Civil (LEC)", style_body),
            Paragraph("Prueba documental electrónica verificable offline mediante Ed25519 y Merkle Root.", style_body),
        ],
        [
            Paragraph("Reglamento eIDAS (UE 910/2014)", style_body),
            Paragraph("Sellado temporal RFC 3161 y firmas asimétricas Ed25519.", style_body),
        ],
        [
            Paragraph("EU AI Act & RGPD Art. 25", style_body),
            Paragraph("Minimización de datos Privacy by Design y contención ex-ante en Capa 7.", style_body),
        ],
    ]
    t_norm = Table(norm_data, colWidths=[180, 343])
    t_norm.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#334155")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("BOX", (0, 0), (-1, -1), 1, border_box),
                ("INNERGRID", (0, 0), (-1, -1), 0.5, border_box),
                ("PADDING", (0, 0), (-1, -1), 5),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    story.extend([t_norm, Spacer(1, 10)])

    story.append(
        Paragraph(
            "<b>DECLARACIÓN OFICIAL DE AUTENTICIDAD:</b><br/>"
            "<i>'Se certifica que la presente Especificación Técnica y Manual Maestro V10.0 constituye el activo "
            "intangible depositado bajo el expediente MS3V-RECON-VALID-2026-ALF-0521 para su dictamen pericial con "
            "Herrero & Asociados y protección de Secreto Empresarial (Ley 1/2019).'</i><br/><br/>"
            "<b>Alfonso Ferrer Torres</b><br/>"
            "Titular Exclusivo S.A.A.R.E. Core - Gabinete Técnico Comercial MS3V",
            style_body,
        )
    )

    doc.build(story, canvasmaker=NumberedCanvasV4)
    print(f"[ÉXITO] PDF Generado en: {output_path.resolve()}")


if __name__ == "__main__":
    construir_pdf_saare_v4()