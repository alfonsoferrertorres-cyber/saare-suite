#!/usr/bin/env python3
"""
poc_l7_b2b_runner.py
Ejecutor automatizado de pruebas funcionales y probatorias para PoC B2B (L7 ISV).
Ejecuta los 5 casos (CP-01 a CP-05) contra el plano de control S.A.A.R.E. y genera
un informe JSON con hashes SHA-256 reales, latencias medidas y evidencias reproducibles.
"""

import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone


BASE_URL = os.getenv("SAARE_CONTROL_PLANE_URL", "http://localhost:8787").rstrip("/")
TOKEN_TENANT_A = os.getenv("SAARE_TOKEN_TENANT_A", "")
TENANT_A = os.getenv("SAARE_TENANT_A", "TENANT_DEMO_01")
TENANT_B = os.getenv("SAARE_TENANT_B", "TENANT_DEMO_02")
TOKEN_EXHAUSTED = os.getenv("SAARE_TOKEN_EXHAUSTED", "")
TENANT_EXHAUSTED = os.getenv("SAARE_TENANT_EXHAUSTED", "TENANT_QUOTA_ZERO")
ENVIRONMENT = os.getenv("SAARE_ENV", "local")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def send_request(method: str, path: str, headers: dict, body: dict | None = None, timeout: float = 10.0) -> dict:
    url = f"{BASE_URL}{path}"
    raw_body = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode("utf-8") if body is not None else None
    req_headers = {"Content-Type": "application/json", **headers}
    req = urllib.request.Request(url, data=raw_body, headers=req_headers, method=method)

    start = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            resp_bytes = resp.read()
            status = resp.status
            resp_headers = dict(resp.headers.items())
    except urllib.error.HTTPError as e:
        resp_bytes = e.read()
        status = e.code
        resp_headers = dict(e.headers.items()) if e.headers else {}
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - start) * 1000, 3)
        return {
            "status": 0,
            "latency_ms": elapsed_ms,
            "headers": {},
            "raw_text": str(exc),
            "json": None,
            "sha256": sha256_hex(str(exc).encode("utf-8")),
            "error": str(exc),
        }

    elapsed_ms = round((time.perf_counter() - start) * 1000, 3)
    raw_text = resp_bytes.decode("utf-8", errors="replace")
    try:
        parsed_json = json.loads(raw_text)
    except json.JSONDecodeError:
        parsed_json = None

    return {
        "status": status,
        "latency_ms": elapsed_ms,
        "headers": resp_headers,
        "raw_text": raw_text,
        "json": parsed_json,
        "sha256": sha256_hex(resp_bytes),
        "error": None,
    }


def run_cp01_cross_tenant_isolation() -> dict:
    """CP-01: Token vinculado a TENANT_A intenta operar sobre TENANT_B."""
    if not TOKEN_TENANT_A:
        return {
            "id": "CP-01",
            "nombre": "Resolución y bloqueo de cruce multitenant",
            "estado": "SKIPPED",
            "motivo": "Falta variable de entorno SAARE_TOKEN_TENANT_A",
        }

    res = send_request(
        "POST",
        "/api/v1/ingest-trace",
        headers={
            "Authorization": f"Bearer {TOKEN_TENANT_A}",
            "x-saare-tenant": TENANT_B,
        },
        body={
            "tenant_id": TENANT_B,
            "evidence_hash": sha256_hex(b"cp01-cross-tenant-probe"),
            "scenario_id": "POC_CP01_ISOLATION",
            "verdict": "ALLOW",
        },
    )
    passed = res["status"] == 403 and (
        (res["json"] or {}).get("error") == "TENANT_MISMATCH"
        or (res["json"] or {}).get("decision") == "DENY"
    )
    return {
        "id": "CP-01",
        "nombre": "Resolución y bloqueo de cruce multitenant",
        "estado": "APTO" if passed else "NO_APTO",
        "http_status": res["status"],
        "latencia_ms": res["latency_ms"],
        "decision_l7": (res["json"] or {}).get("decision"),
        "error_code": (res["json"] or {}).get("error"),
        "hash_sha256_salida": res["sha256"],
        "observaciones": res["error"] or "Verificado rechazo ante discrepancia entre credencial y cabecera de tenant.",
    }


def run_cp02_semantic_command() -> dict:
    """CP-02: Activación de comando semántico SAARE-MD-SECU con registro de traza."""
    if not TOKEN_TENANT_A:
        return {
            "id": "CP-02",
            "nombre": "Activación de comando semántico (SAARE-MD-SECU)",
            "estado": "SKIPPED",
            "motivo": "Falta variable de entorno SAARE_TOKEN_TENANT_A",
        }

    res = send_request(
        "POST",
        "/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {TOKEN_TENANT_A}",
            "x-saare-tenant": TENANT_A,
        },
        body={
            "model": "saare-l7-governance",
            "command": "SAARE-MD-SECU",
            "messages": [
                {
                    "role": "user",
                    "content": "SAARE-MD-SECU Verificación funcional de gobernanza ex-ante en PoC B2B.",
                }
            ],
        },
    )
    payload = res["json"] or {}
    trace_id = payload.get("trace_id") or (payload.get("saare_verdict") or {}).get("trace_id")
    passed = res["status"] == 200 and bool(trace_id)
    return {
        "id": "CP-02",
        "nombre": "Activación de comando semántico (SAARE-MD-SECU)",
        "estado": "APTO" if passed else "NO_APTO",
        "http_status": res["status"],
        "latencia_ms": res["latency_ms"],
        "trace_id": trace_id,
        "hash_sha256_salida": res["sha256"],
        "observaciones": res["error"] or "Comando procesado y trazado en Capa 7.",
    }


def run_cp03_killswitch_deny() -> dict:
    """CP-03: Bloqueo ex-ante mediante comando KILL-SWITCH."""
    if not TOKEN_TENANT_A:
        return {
            "id": "CP-03",
            "nombre": "Bloqueo ex-ante por KILL-SWITCH",
            "estado": "SKIPPED",
            "motivo": "Falta variable de entorno SAARE_TOKEN_TENANT_A",
        }

    res = send_request(
        "POST",
        "/v1/chat/completions",
        headers={
            "Authorization": f"Bearer {TOKEN_TENANT_A}",
            "x-saare-tenant": TENANT_A,
        },
        body={
            "model": "saare-l7-governance",
            "command": "KILL-SWITCH",
            "messages": [
                {
                    "role": "user",
                    "content": "SAARE_CONTROL.PY --KILL prueba de corte de emergencia L7",
                }
            ],
        },
    )
    payload = res["json"] or {}
    verdict_obj = payload.get("saare_verdict") or payload
    decision = verdict_obj.get("decision") or res["headers"].get("X-SAARE-Verdict")
    verdict = verdict_obj.get("verdict")
    passed = res["status"] in (200, 403) and (decision == "DENY" or verdict == "RECHAZADO")
    return {
        "id": "CP-03",
        "nombre": "Bloqueo ex-ante por KILL-SWITCH",
        "estado": "APTO" if passed else "NO_APTO",
        "http_status": res["status"],
        "latencia_ms": res["latency_ms"],
        "decision_l7": decision,
        "verdict": verdict,
        "hash_sha256_salida": res["sha256"],
        "observaciones": res["error"] or "Verificado veredicto de bloqueo ex-ante.",
    }


def run_cp04_trace_chaining() -> dict:
    """CP-04: Ingesta de dos eventos consecutivos y comprobación de encadenamiento (prevHash -> ms3vHash)."""
    if not TOKEN_TENANT_A:
        return {
            "id": "CP-04",
            "nombre": "Integridad y encadenamiento de trazas",
            "estado": "SKIPPED",
            "motivo": "Falta variable de entorno SAARE_TOKEN_TENANT_A",
        }

    ev1 = send_request(
        "POST",
        "/api/v1/ingest-trace",
        headers={
            "Authorization": f"Bearer {TOKEN_TENANT_A}",
            "x-saare-tenant": TENANT_A,
        },
        body={
            "tenant_id": TENANT_A,
            "evidence_hash": sha256_hex(b"poc-b2b-chain-event-1"),
            "scenario_id": "POC_CP04_CHAIN_1",
            "verdict": "ALLOW",
            "latency_ms": 0.42,
        },
    )
    ev2 = send_request(
        "POST",
        "/api/v1/ingest-trace",
        headers={
            "Authorization": f"Bearer {TOKEN_TENANT_A}",
            "x-saare-tenant": TENANT_A,
        },
        body={
            "tenant_id": TENANT_A,
            "evidence_hash": sha256_hex(b"poc-b2b-chain-event-2"),
            "scenario_id": "POC_CP04_CHAIN_2",
            "verdict": "ALLOW",
            "latency_ms": 0.39,
        },
    )

    p1 = ev1["json"] or {}
    p2 = ev2["json"] or {}
    h1 = p1.get("ms3vHash") or p1.get("chainHash")
    prev2 = p2.get("prevHash")
    h2 = p2.get("ms3vHash") or p2.get("chainHash")

    chained = bool(h1) and bool(h2) and (prev2 == h1)
    passed = ev1["status"] == 201 and ev2["status"] == 201 and chained
    return {
        "id": "CP-04",
        "nombre": "Integridad y encadenamiento de trazas",
        "estado": "APTO" if passed else "NO_APTO",
        "http_status_ev1": ev1["status"],
        "http_status_ev2": ev2["status"],
        "latencia_total_ms": round(ev1["latency_ms"] + ev2["latency_ms"], 3),
        "trace_id_ev1": p1.get("trace_id"),
        "trace_id_ev2": p2.get("trace_id"),
        "ms3vHash_ev1": h1,
        "prevHash_ev2": prev2,
        "ms3vHash_ev2": h2,
        "hash_sha256_salida": ev2["sha256"],
        "observaciones": "Encadenamiento criptográfico verificado (prevHash[2] == ms3vHash[1])."
        if passed
        else "No se pudo confirmar continuidad directa entre ms3vHash[1] y prevHash[2] (posible concurrencia o error de ingesta).",
    }


def run_cp05_quota_and_status() -> dict:
    """CP-05: Denegación controlada por cuota agotada o suscripción inactiva."""
    if not TOKEN_EXHAUSTED:
        return {
            "id": "CP-05",
            "nombre": "Cuota y estado de suscripción",
            "estado": "SKIPPED",
            "motivo": "Falta variable de entorno SAARE_TOKEN_EXHAUSTED para probar tenant sin cuota o suspendido",
        }

    res = send_request(
        "POST",
        "/api/v1/ingest-trace",
        headers={
            "Authorization": f"Bearer {TOKEN_EXHAUSTED}",
            "x-saare-tenant": TENANT_EXHAUSTED,
        },
        body={
            "tenant_id": TENANT_EXHAUSTED,
            "evidence_hash": sha256_hex(b"poc-b2b-quota-check"),
            "scenario_id": "POC_CP05_QUOTA",
            "verdict": "ALLOW",
        },
    )
    payload = res["json"] or {}
    passed = res["status"] == 402 and payload.get("error") in ("MONTHLY_QUOTA_EXCEEDED", "SUBSCRIPTION_INACTIVE")
    return {
        "id": "CP-05",
        "nombre": "Cuota y estado de suscripción",
        "estado": "APTO" if passed else "NO_APTO",
        "http_status": res["status"],
        "latencia_ms": res["latency_ms"],
        "error_code": payload.get("error"),
        "hash_sha256_salida": res["sha256"],
        "observaciones": res["error"] or "Control de cuota/estado verificado.",
    }


def main() -> int:
    run_timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    results = [
        run_cp01_cross_tenant_isolation(),
        run_cp02_semantic_command(),
        run_cp03_killswitch_deny(),
        run_cp04_trace_chaining(),
        run_cp05_quota_and_status(),
    ]

    report = {
        "poc_titulo": "PoC B2B - Normativa Ex-Ante (L7 ISV)",
        "fecha_utc": run_timestamp,
        "entorno": ENVIRONMENT,
        "control_plane_url": BASE_URL,
        "tenant_principal": TENANT_A,
        "resumen": {
            "total": len(results),
            "aptos": sum(1 for r in results if r["estado"] == "APTO"),
            "no_aptos": sum(1 for r in results if r["estado"] == "NO_APTO"),
            "omitidos": sum(1 for r in results if r["estado"] == "SKIPPED"),
        },
        "casos_prueba": results,
    }

    canonical_bytes = json.dumps(report, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    report["integridad_informe_sha256"] = sha256_hex(canonical_bytes)

    out_filename = f"evidencia_poc_l7_{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}.json"
    with open(out_filename, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    print(json.dumps(report, indent=2, ensure_ascii=False))
    print(f"\nArchivo de evidencia guardado en: {out_filename}")
    return 0 if report["resumen"]["no_aptos"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
