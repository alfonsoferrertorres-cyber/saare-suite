#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Módulo de Anclaje de Raíz Notarial - S.A.A.R.E. Protocol v10.0
Conector API REST v2 de Safe Creative
"""

import argparse
import hashlib
import json
import os
import time
import requests

from config_paths import MANIFEST_PATH, SC_CONFIG_PATH, ensure_runtime_dirs


def cargar_configuracion() -> dict:
    ensure_runtime_dirs()

    env_key = os.environ.get("SAARE_SC_API_KEY", "").strip()
    env_secret = os.environ.get("SAARE_SC_SHARED_SECRET", "").strip()
    if env_key and env_secret:
        return {
            "api_key": env_key,
            "shared_secret": env_secret,
            "user_code": os.environ.get("SAARE_SC_USER_CODE", "48553065L"),
            "api_url": os.environ.get("SAARE_SC_API_URL", "https://api.safecreative.org/v2/"),
        }

    if not SC_CONFIG_PATH.exists():
        plantilla = {
            "api_key": "TU_API_KEY_SAFE_CREATIVE",
            "shared_secret": "TU_SHARED_SECRET_SAFE_CREATIVE",
            "user_code": "48553065L",
            "api_url": "https://api.safecreative.org/v2/",
        }
        with open(SC_CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(plantilla, f, indent=4)
        print(f"[!] Plantilla de configuración creada fuera del repo en: {SC_CONFIG_PATH}")
        return plantilla

    with open(SC_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def firmar_peticion_auth(shared_secret: str, params: dict) -> str:
    # Contrato de firma de parámetros exigido por Safe Creative API v2
    keys_sorted = sorted(params.keys())
    base_string = shared_secret + "".join(f"{k}{params[k]}" for k in keys_sorted)
    return hashlib.sha1(base_string.encode("utf-8")).hexdigest()


def sincronizar_boveda_safe_creative(simulate: bool = False):
    if not MANIFEST_PATH.exists():
        print(f"[ERROR] No se encuentra el manifiesto en {MANIFEST_PATH}. Ejecuta primero anclaje_merkle.py")
        return

    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    config = cargar_configuracion()
    merkle_root = manifest.get("merkle_root_sha256")
    expediente = manifest.get("expediente")

    print(f"[*] Iniciando anclaje de Merkle Root: {merkle_root}")
    print(f"[*] Expediente Master: {expediente}")

    is_placeholder = config.get("api_key") in ("", "TU_API_KEY_SAFE_CREATIVE")
    if is_placeholder and not simulate:
        print(f"[ERROR] Faltan credenciales reales en {SC_CONFIG_PATH} (o ejecuta con --simulate para pruebas).")
        return

    if simulate:
        mock_registry_code = f"SC-SIM-2026-{int(time.time())}"
        manifest["safe_creative_anchor"] = {
            "status": "ANCHORED_SIMULATED",
            "registry_code": mock_registry_code,
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "sha256_root": merkle_root,
        }
        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=4)
        print(f"[SIMULACIÓN] Merkle Root registrado con código de prueba: {mock_registry_code}")
        return

    params = {
        "component": "work.register",
        "authkey": config["api_key"],
        "title": f"SAARE_Vault_D1_Anchor_{int(time.time())}",
        "code": expediente,
        "hash": merkle_root,
        "usercode": config["user_code"],
        "registrytype": "CONFIDENTIAL_TRADE_SECRET",
    }

    try:
        params["signature"] = firmar_peticion_auth(config["shared_secret"], params)
        response = requests.post(config["api_url"], data=params, timeout=15)
        res_data = response.json()

        if response.status_code == 200 and res_data.get("status") == "SUCCESS":
            reg_code = res_data.get("registry_code")
            manifest["safe_creative_anchor"] = {
                "status": "ANCHORED_CONFIRMED",
                "registry_code": reg_code,
                "timestamp_eidas": res_data.get("timestamp"),
                "sha256_root": merkle_root,
            }
            with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
                json.dump(manifest, f, indent=4)
            print(f"[ÉXITO REAL] Anclaje en Safe Creative completado: {reg_code}")
        else:
            print(f"[ERROR API] Safe Creative devolvió: {res_data}")
    except Exception as exc:
        print(f"[EXCEPCIÓN] Error al conectar con Safe Creative API: {exc}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sincronización del Merkle Root con Safe Creative.")
    parser.add_argument("--simulate", action="store_true", help="Ejecuta un anclaje simulado de desarrollo.")
    args = parser.parse_args()
    sincronizar_boveda_safe_creative(simulate=args.simulate)