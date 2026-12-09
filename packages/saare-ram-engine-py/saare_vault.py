from __future__ import annotations

import ctypes
import hashlib
import hmac
import math
import os
import secrets
import struct
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Optional


def _zero_bytearray(buf: bytearray) -> None:
    """Sobrescribe con ceros (0x00) un bytearray mutable en memoria."""
    for i in range(len(buf)):
        buf[i] = 0


def _lock_bytearray_ram(buf: bytearray) -> bool:
    """
    Intenta fijar el buffer en RAM para reducir el riesgo de paginación a swap/pagefile.
    Devuelve True si el SO lo permite, False en caso contrario (fail-safe).
    """
    if not buf:
        return False
    addr = ctypes.addressof((ctypes.c_char * len(buf)).from_buffer(buf))
    size = len(buf)
    try:
        if sys.platform.startswith("linux"):
            libc = ctypes.CDLL("libc.so.6", use_errno=True)
            res = libc.mlock(ctypes.c_void_p(addr), ctypes.c_size_t(size))
            return res == 0
        if sys.platform == "win32":
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            res = kernel32.VirtualLock(ctypes.c_void_p(addr), ctypes.c_size_t(size))
            return bool(res)
    except Exception:
        return False
    return False


def _unlock_bytearray_ram(buf: bytearray) -> None:
    """Libera el bloqueo de páginas en RAM antes de purgar."""
    if not buf:
        return
    addr = ctypes.addressof((ctypes.c_char * len(buf)).from_buffer(buf))
    size = len(buf)
    try:
        if sys.platform.startswith("linux"):
            libc = ctypes.CDLL("libc.so.6", use_errno=True)
            libc.munlock(ctypes.c_void_p(addr), ctypes.c_size_t(size))
        elif sys.platform == "win32":
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.VirtualUnlock(ctypes.c_void_p(addr), ctypes.c_size_t(size))
    except Exception:
        pass


@dataclass
class SessionSecrets:
    """Material criptográfico efímero de sesión (solo en memoria RAM)."""
    salt_buf: bytearray
    scale_factor: float
    date_shift_days: int

    def purge(self) -> None:
        _unlock_bytearray_ram(self.salt_buf)
        _zero_bytearray(self.salt_buf)
        self.scale_factor = 1.0
        self.date_shift_days = 0


class SessionVault:
    """
    Bóveda volátil de sesión en RAM (Zero-Disk).
    Genera identificadores opacos HMAC-BPE ([A-Z]{3}-\\d{2}), escalado lineal,
    desplazamiento afín de fechas en múltiplos de 7 días y purga zero-fill.
    """

    def __init__(self, session_id: Optional[str] = None, lock_ram: bool = True) -> None:
        self.session_id: str = session_id or f"ses_{secrets.token_hex(8)}"
        self.created_at_utc: str = datetime.utcnow().isoformat() + "Z"
        self._closed: bool = False

        # Sal efímera de 32 bytes generada con CSPRNG
        salt_bytes = secrets.token_bytes(32)
        self._secrets = SessionSecrets(
            salt_buf=bytearray(salt_bytes),
            scale_factor=self._generate_non_integer_scale(),
            date_shift_days=self._generate_week_shift_days(),
        )
        if lock_ram:
            _lock_bytearray_ram(self._secrets.salt_buf)

        # Mapas bidireccionales estrictamente en RAM
        self._forward_map: dict[tuple[str, str], str] = {}
        self._reverse_map: dict[str, tuple[str, str]] = {}
        self._unit_map: dict[str, str] = {}
        self._reverse_unit_map: dict[str, str] = {}
        self._used_tokens: set[str] = set()

    @staticmethod
    def _generate_non_integer_scale() -> float:
        """Factor aleatorio positivo no entero (> 0, != 1.0) para magnitudes lineales."""
        while True:
            raw_u32 = struct.unpack("!I", secrets.token_bytes(4))[0]
            # Rango [0.35, 2.75] evitando valores cercanos a enteros
            factor = round(0.35 + (raw_u32 / 0xFFFFFFFF) * 2.40, 6)
            if abs(factor - round(factor)) > 0.05 and factor > 0.1:
                return factor

    @staticmethod
    def _generate_week_shift_days() -> int:
        """Desplazamiento en múltiplos de 7 días para preservar día de la semana y plazos."""
        weeks = secrets.randbelow(25) + 1  # 1 a 25 semanas (7 a 175 días)
        return weeks * 7

    def _ensure_open(self) -> None:
        if self._closed:
            raise RuntimeError(f"La bóveda de sesión '{self.session_id}' ya fue purgada y cerrada.")

    def _hmac_token_candidate(self, category: str, real_value: str, attempt: int) -> str:
        msg = f"{category}|{attempt}|{real_value}".encode("utf-8")
        digest = hmac.new(bytes(self._secrets.salt_buf), msg, hashlib.sha256).digest()

        # 3 letras mayúsculas BPE-friendly + 2 dígitos (00-99)
        letters = "".join(chr(65 + (digest[i] % 26)) for i in range(3))
        digits = f"{digest[3] % 100:02d}"
        return f"{letters}-{digits}"

    def tokenize_entity(self, real_value: str, category: str = "ENT") -> str:
        """Asigna o recupera un token opaco [A-Z]{3}-\\d{2} determinista dentro de la sesión."""
        self._ensure_open()
        norm_val = real_value.strip()
        key = (category.upper(), norm_val)
        if key in self._forward_map:
            return self._forward_map[key]

        attempt = 0
        while True:
            candidate = self._hmac_token_candidate(category.upper(), norm_val, attempt)
            existing = self._reverse_map.get(candidate)
            if existing is None or existing == key:
                self._forward_map[key] = candidate
                self._reverse_map[candidate] = key
                self._used_tokens.add(candidate)
                return candidate
            attempt += 1

    def tokenize_unit(self, unit_symbol: str) -> str:
        """Asigna un identificador abstracto de unidad (U1, U2, ...) en la sesión."""
        self._ensure_open()
        clean_unit = unit_symbol.strip()
        if clean_unit in self._unit_map:
            return self._unit_map[clean_unit]
        idx = len(self._unit_map) + 1
        code = f"U{idx}"
        self._unit_map[clean_unit] = code
        self._reverse_unit_map[code] = clean_unit
        return code

    def scale_linear_value(self, real_number: float, unit_symbol: str) -> str:
        """Escala linealmente una magnitud y abstrae la unidad como ~valor~ Uk."""
        self._ensure_open()
        scaled = round(float(real_number) * self._secrets.scale_factor, 4)
        unit_code = self.tokenize_unit(unit_symbol)
        # Guardamos relación inversa para magnitudes escaladas
        token_key = f"__NUM__:{unit_code}:{scaled}"
        self._reverse_map[token_key] = (f"NUM:{unit_code}", f"{real_number}|{unit_symbol}")
        return f"~{scaled}~ {unit_code}"

    def shift_date_ddmmyyyy(self, date_str: str) -> str:
        """Traslada fecha DD/MM/YYYY restando Delta_t (múltiplo de 7 días)."""
        self._ensure_open()
        dt = datetime.strptime(date_str.strip(), "%d/%m/%Y")
        shifted = dt - timedelta(days=self._secrets.date_shift_days)
        shifted_str = shifted.strftime("%d/%m/%Y")
        self._reverse_map[f"__DATE__:{shifted_str}"] = ("DATE", date_str.strip())
        return shifted_str

    def rehydrate_token(self, token: str) -> Optional[str]:
        """Resuelve un token opaco [A-Z]{3}-\\d{2} a su valor original en RAM."""
        if self._closed:
            return None
        entry = self._reverse_map.get(token)
        return entry[1] if entry else None

    def rehydrate_scaled_quantity(self, scaled_num_str: str, unit_code: str) -> Optional[str]:
        """Reconstruye valor original y unidad real a partir de un escalado y código Uk."""
        if self._closed:
            return None
        try:
            scaled_val = float(scaled_num_str)
        except ValueError:
            return None
        if math.isclose(self._secrets.scale_factor, 0.0):
            return None
        unit_real = self._reverse_unit_map.get(unit_code)
        if not unit_real:
            return None
        original_num = round(scaled_val / self._secrets.scale_factor, 4)
        # Si es entero exacto dentro de tolerancia, lo mostramos limpio
        if abs(original_num - round(original_num)) < 1e-6:
            num_fmt = str(int(round(original_num)))
        else:
            num_fmt = f"{original_num:g}"
        return f"{num_fmt} {unit_real}"

    def rehydrate_shifted_date(self, shifted_date_str: str) -> Optional[str]:
        """Reconstruye la fecha original sumando Delta_t."""
        if self._closed:
            return None
        cached = self._reverse_map.get(f"__DATE__:{shifted_date_str.strip()}")
        if cached:
            return cached[1]
        try:
            dt = datetime.strptime(shifted_date_str.strip(), "%d/%m/%Y")
            restored = dt + timedelta(days=self._secrets.date_shift_days)
            return restored.strftime("%d/%m/%Y")
        except ValueError:
            return None

    @property
    def protected_count(self) -> int:
        return len(self._forward_map)

    def purge_and_close(self) -> dict[str, object]:
        """Purga determinista zero-fill de secretos y estructuras en RAM."""
        count = self.protected_count
        self._secrets.purge()
        self._forward_map.clear()
        self._reverse_map.clear()
        self._unit_map.clear()
        self._reverse_unit_map.clear()
        self._used_tokens.clear()
        self._closed = True
        return {
            "session_id": self.session_id,
            "purged": True,
            "zero_fill": True,
            "cleared_entities": count,
        }


if __name__ == "__main__":
    vault = SessionVault(lock_ram=False)
    t_ent = vault.tokenize_entity("Cliente Acme Iberica SL", "ORG")
    t_qty = vault.scale_linear_value(12500.0, "€")
    t_dt = vault.shift_date_ddmmyyyy("15/12/2026")
    print("Token ORG:", t_ent, "-> Rehidratado:", vault.rehydrate_token(t_ent))
    print("Magnitud:", t_qty, "-> Rehidratada:", vault.rehydrate_scaled_quantity(t_qty.split("~")[1], "U1"))
    print("Fecha:", t_dt, "-> Rehidratada:", vault.rehydrate_shifted_date(t_dt))
    print("Purga:", vault.purge_and_close())