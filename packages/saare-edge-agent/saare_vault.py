"""
saare_vault.py
Bóveda Volátil de Sesión en RAM (Zero-Disk) — Protocolo S.A.A.R.E. / MS3V
Autoría: Alfonso Ferrer Torres — Gabinete Técnico Comercial MS3V
"""

import ctypes
import hashlib
import hmac
import platform
import secrets
from typing import Dict, List, Optional


class SessionVault:
    """
    Gestiona el estado criptográfico efímero de una sesión en memoria volátil (RAM),
    sin persistencia en disco y con purga determinista (zero-fill) al cierre.
    """

    BPE_PREFIXES = ["XAL", "VEX", "KOR", "ZUN", "MIR", "TAL", "BOK", "FEN", "RUL", "SYP"]

    def __init__(self, sensitive_entities: Optional[List[str]] = None):
        # 1. Generación de secretos efímeros mediante CSPRNG
        self._session_salt: bytearray = bytearray(secrets.token_bytes(32))
        self._scale_factor: float = round(secrets.SystemRandom().uniform(0.0137, 0.8943), 6)
        # Desplazamiento temporal en múltiplos de 7 días para conservar congruencia semanal
        self._epoch_shift_days: int = secrets.SystemRandom().randint(50, 300) * 7

        # 2. Tablas hash bidireccionales en RAM
        self._forward_map: Dict[str, str] = {}   # HMAC(entidad) -> Token BPE
        self._reverse_map: Dict[str, bytearray] = {}  # Token BPE -> Entidad real (bytearray mutable)
        self._unit_map: Dict[str, str] = {}      # U_idx -> Unidad real
        self._counter: int = 1
        self._unit_counter: int = 1

        # Entidades críticas ordenadas de mayor a menor longitud para evitar colisiones parciales
        self._known_entities: List[str] = sorted(
            set(sensitive_entities or []), key=len, reverse=True
        )

        # Intentar bloquear páginas de memoria contra swapping del SO
        self._lock_process_memory()

    @staticmethod
    def _lock_process_memory() -> bool:
        """
        Solicita al sistema operativo fijar las páginas en RAM física (evita pagefile/swap).
        """
        system = platform.system()
        try:
            if system == "Linux":
                libc = ctypes.CDLL("libc.so.6", use_errno=True)
                # MCL_CURRENT (1) | MCL_FUTURE (2)
                return libc.mlockall(3) == 0
            elif system == "Windows":
                kernel32 = ctypes.windll.kernel32
                handle = kernel32.GetCurrentProcess()
                # Amplía mínimamente el working set para asegurar bloqueo
                return bool(kernel32.SetProcessWorkingSetSize(handle, ctypes.c_size_t(1024 * 1024 * 16), ctypes.c_size_t(1024 * 1024 * 64)))
        except Exception:
            pass
        return False

    @property
    def known_entities(self) -> List[str]:
        return self._known_entities

    @property
    def scale_factor(self) -> float:
        return self._scale_factor

    @property
    def epoch_shift_days(self) -> int:
        return self._epoch_shift_days

    def register_entity(self, entity: str) -> None:
        if entity and entity not in self._known_entities:
            self._known_entities.append(entity)
            self._known_entities.sort(key=len, reverse=True)

    def get_or_create_bpe_token(self, real_value: str) -> str:
        """
        Asigna un identificador opaco compacto [A-Z]{3}-\d{2} amigable con tokenizadores BPE,
        derivado determinísticamente dentro de la sesión vía HMAC-SHA256.
        """
        digest = hmac.new(
            bytes(self._session_salt),
            real_value.encode("utf-8"),
            hashlib.sha256
        ).hexdigest()

        if digest in self._forward_map:
            return self._forward_map[digest]

        prefix_idx = int(digest[:4], 16) % len(self.BPE_PREFIXES)
        token = f"{self.BPE_PREFIXES[prefix_idx]}-{self._counter:02d}"
        self._counter += 1

        self._forward_map[digest] = token
        self._reverse_map[token] = bytearray(real_value.encode("utf-8"))
        return token

    def resolve_bpe_token(self, token: str) -> Optional[str]:
        """Recupera el valor original en RAM para rehidratación."""
        raw = self._reverse_map.get(token)
        if raw is None:
            return None
        return raw.decode("utf-8")

    def all_reverse_tokens(self) -> Dict[str, str]:
        """Devuelve vista instantánea de tokens activos en memoria."""
        return {tok: val.decode("utf-8") for tok, val in self._reverse_map.items()}

    def get_or_create_unit_token(self, unit: str) -> str:
        """Abstrae unidades físicas o monetarias en identificadores neutros U1, U2..."""
        for k, v in self._unit_map.items():
            if v == unit:
                return k
        u_token = f"U{self._unit_counter}"
        self._unit_counter += 1
        self._unit_map[u_token] = unit
        return u_token

    def resolve_unit_token(self, u_token: str) -> Optional[str]:
        return self._unit_map.get(u_token)

    def purge_ram(self) -> None:
        """
        Destrucción volátil determinista (zero-fill): sobrescribe con bytes nulos
        los secretos y mapas en memoria antes de liberar referencias.
        """
        for i in range(len(self._session_salt)):
            self._session_salt[i] = 0

        for _, buf in self._reverse_map.items():
            for i in range(len(buf)):
                buf[i] = 0

        self._reverse_map.clear()
        self._forward_map.clear()
        self._unit_map.clear()
        self._known_entities.clear()
        self._scale_factor = 0.0
        self._epoch_shift_days = 0
