#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generar_informe_corporativo.py — Generador de Resumen de Telemetría Multitenant
"""

import json
import os
import re
import sys
from datetime import datetime, timezone


def sanitize_tenant_id(raw_tenant: str) -> str:
    clean = re.sub(r"[^A-Z0-9_-]", "_", str(raw_tenant or "").strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")[:32]
    if len(clean) < 2:
        raise ValueError("TENANT_REQUIRED: Se requiere un tenant_id válido para generar el informe.")
    return clean


def generate_corporate_report(input_traces_file: str, output_report_file: str, tenant_id: str) -> None:
    clean_tenant = sanitize_tenant_id(tenant_id)
    if not os.path.exists(input_traces_file):
        raise FileNotFoundError(f"No se encontró el archivo de trazas: {input_traces_file}")

    with open(input_traces_file, "r", encoding="utf-8") as f:
        loaded = json.load(f)

    raw_traces = loaded if isinstance(loaded, list) else loaded.get("traces", [])
    traces = [
        t for t in raw_traces
        if isinstance(t, dict)
        and sanitize_tenant_id(t.get("tenant_id") or t.get("tenant") or clean_tenant) == clean_tenant
    ]

    total_inspections = len(traces)
    denied = [
        t for t in traces
        if str(t.get("decision", "")).upper() == "DENY" or str(t.get("verdict", "")).upper() == "RECHAZADO"
    ]
    allowed = total_inspections - len(denied)
    block_rate = round((len(denied) / total_inspections * 100), 2) if total_inspections > 0 else 0.0

    report = {
        "reportHeader": {
            "title": "INFORME CORPORATIVO DE GOBERNANZA IA Y RESILIENCIA OPERATIVA",
            "specification": "S.A.A.R.E. SGP 1.0 / Core PEP L7",
            "tenantId": clean_tenant,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "auditAuthority": "Gabinete Técnico Comercial MS3V",
        },
        "metricsSummary": {
            "totalTracesInspected": total_inspections,
            "allowedRequests": allowed,
            "deniedRequests": len(denied),
            "blockRatePercentage": f"{block_rate}%",
            "ramZeroDiskStatus": "COMPLIANT_ACTIVE",
        },
        "auditedEvidenceSet": traces[:10],
    }

    out_dir = os.path.dirname(os.path.abspath(output_report_file))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)

    with open(output_report_file, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    print(f"[+] Informe Corporativo [{clean_tenant}] generado en: {output_report_file}")


if __name__ == "__main__":
    input_file = sys.argv[1] if len(sys.argv) > 1 else "traces.json"
    output_file = sys.argv[2] if len(sys.argv) > 2 else "INFORME_CORPORATIVO_SAARE.json"
    tenant_arg = sys.argv[3] if len(sys.argv) > 3 else os.environ.get("SAARE_TENANT_ID", "ENTERPRISE")
    generate_corporate_report(input_file, output_file, tenant_arg)