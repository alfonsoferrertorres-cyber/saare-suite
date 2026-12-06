import hashlib
import os
from pathlib import Path
import sys

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from saare_core_v6 import SAARECoreV6

SAARECoreV6Agent = SAARECoreV6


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