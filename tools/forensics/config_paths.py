#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Resolución centralizada y portable de rutas para herramientas forenses S.A.A.R.E."""

import os
from pathlib import Path

# Raíz del monorepo: CLOUD_ISV_DESARROLLO_AGOSTO
REPO_ROOT = Path(__file__).resolve().parents[2]

# Carpetas existentes en el monorepo
VAULT_DIR = Path(os.environ.get("SAARE_VAULT_DIR", REPO_ROOT / "vault"))
SELLOS_DIR = Path(os.environ.get("SAARE_SELLOS_DIR", REPO_ROOT / "sellos"))
TOOLS_DIR = Path(__file__).resolve().parent

# Carpeta externa para claves privadas y credenciales (fuera de Git)
KEYS_DIR = Path(os.environ.get("SAARE_KEYS_DIR", Path.home() / ".saare_keys"))

# Artefactos principales
DB_PATH = VAULT_DIR / "boveda_d1.db"
MANIFEST_PATH = VAULT_DIR / "boveda_d1_master_receipt.json"
TSR_PATH = SELLOS_DIR / "sello_eidas_rfc3161.tsr"
OVP_STAGING_DIR = VAULT_DIR / "open_verification_package"
OVP_ZIP_PATH = VAULT_DIR / "Open_Verification_Package_MS3V.zip"
PDF_MANUAL_PATH = VAULT_DIR / "Manual_Oficial_SAARE_V10_MS3V.pdf"

# Clave pública (prioriza la de raíz del monorepo; respaldo en KEYS_DIR)
PUBLIC_KEY_PATH = (
    REPO_ROOT / "saare_ed25519_public.pem"
    if (REPO_ROOT / "saare_ed25519_public.pem").exists()
    else KEYS_DIR / "ed25519_public.pem"
)
PRIVATE_KEY_PATH = Path(
    os.environ.get("SAARE_ED25519_PRIVATE_KEY_PATH", KEYS_DIR / "ed25519_private.pem")
)
SC_CONFIG_PATH = Path(
    os.environ.get("SAARE_SC_CONFIG_PATH", KEYS_DIR / "safe_creative_config.json")
)


def ensure_runtime_dirs() -> None:
    VAULT_DIR.mkdir(parents=True, exist_ok=True)
    SELLOS_DIR.mkdir(parents=True, exist_ok=True)
    KEYS_DIR.mkdir(parents=True, exist_ok=True)