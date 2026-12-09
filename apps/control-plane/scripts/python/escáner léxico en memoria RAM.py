import re
import hmac
import hashlib
import secrets
from datetime import datetime, timedelta
from typing import Dict, List, Tuple

class VolatileRamSanitizer:
    """
    Motor de sanitización ex-ante y rehidratación en memoria volátil (Zero-Disk).
    """
    
    # Tablas de búsqueda O(1) en memoria
    UNIT_WHITELIST = {"€", "$", "usd", "eur", "kw", "w", "v", "a", "hz", "kg", "m", "ohm"}
    STRUCTURAL_PREFIXES = {"art", "art.", "artículo", "iso", "une", "fase", "paso", "versión", "v", "n.º", "ref", "patente"}
    NONLINEAR_OPERATORS = {"^", "**", "²", "³", "sqrt", "log", "ln", "sin", "cos", "tan"}
    
    # Alfabeto fonético compacto para tokens amigables con BPE (2-3 tokens máx.)
    BPE_PREFIXES = ["XAL", "VEX", "KOR", "ZUN", "MIR", "TAL", "BOK", "FEN", "RUL", "SYP"]

    def __init__(self, sensitive_entities: List[str] = None):
        # 1. Generación de secretos efímeros de sesión en RAM
        self._session_salt: bytes = secrets.token_bytes(32)
        # Factor k aleatorio no entero (evita potencias de 10)
        self._scale_factor: float = round(secrets.SystemRandom().uniform(0.0137, 0.8943), 6)
        # Desplazamiento temporal en días (múltiplo de 7 para conservar día de la semana)
        self._epoch_shift_days: int = secrets.SystemRandom().randint(50, 300) * 7
        
        # 2. Bóvedas bidireccionales en memoria
        self._forward_map: Dict[str, str] = {}   # HMAC(entidad) -> Token BPE
        self._reverse_map: Dict[str, str] = {}   # Token BPE -> Entidad real
        self._unit_map: Dict[str, str] = {}      # U_idx -> Unidad real
        self._counter = 1
        self._unit_counter = 1

        # Pre-registro de entidades sensibles conocidas (clientes, proyectos, etc.)
        self._known_entities = sorted(sensitive_entities or [], key=len, reverse=True)

    def _get_or_create_bpe_token(self, real_value: str) -> str:
        """Genera un token compacto determinista dentro de la sesión."""
        digest = hmac.new(self._session_salt, real_value.encode("utf-8"), hashlib.sha256).hexdigest()
        if digest in self._forward_map:
            return self._forward_map[digest]
        
        prefix_idx = int(digest[:4], 16) % len(self.BPE_PREFIXES)
        token = f"{self.BPE_PREFIXES[prefix_idx]}-{self._counter:02d}"
        self._counter += 1
        
        self._forward_map[digest] = token
        self._reverse_map[token] = real_value
        return token

    def _get_or_create_unit_token(self, unit: str) -> str:
        """Abstrae unidades físicas o monetarias."""
        for k, v in self._unit_map.items():
            if v == unit:
                return k
        u_token = f"U{self._unit_counter}"
        self._unit_counter += 1
        self._unit_map[u_token] = unit
        return u_token

    def _is_nonlinear_clause(self, text: str, span_start: int, span_end: int) -> bool:
        """Evalúa la ventana de cláusula en busca de operadores no lineales."""
        clause_start = max(text.rfind(".", 0, span_start), text.rfind(";", 0, span_start), text.rfind("\n", 0, span_start)) + 1
        next_dot = text.find(".", span_end)
        clause_end = next_dot if next_dot != -1 else len(text)
        clause = text[clause_start:clause_end].lower()
        
        return any(op in clause for op in self.NONLINEAR_OPERATORS)

    def sanitize_outbound(self, prompt: str) -> str:
        """
        Fase de Ida: Escaneo léxico en una pasada y sustitución ex-ante en RAM.
        """
        sanitized = prompt

        # Paso 1: Sustitución de entidades nombradas / propiedad intelectual
        for entity in self._known_entities:
            if entity in sanitized:
                token = self._get_or_create_bpe_token(entity)
                sanitized = sanitized.replace(entity, token)

        # Paso 2: Nivel 1 - Filtro de Fechas (DD/MM/YYYY) con desplazamiento afín
        def shift_date(match: re.Match) -> str:
            date_str = match.group(0)
            try:
                dt = datetime.strptime(date_str, "%d/%m/%Y")
                shifted = dt - timedelta(days=self._epoch_shift_days)
                return shifted.strftime("%d/%m/%Y")
            except ValueError:
                return date_str

        sanitized = re.sub(r"\b\d{2}/\d{2}/\d{4}\b", shift_date, sanitized)

        # Paso 3: Cascada léxica sobre magnitudes numéricas
        # Captura el número y una posible unidad contigua
        num_pattern = re.compile(r"(?<!\w)(\d+(?:[.,]\d+)?)(?:\s*([a-zA-Z€$%‰]+))?")

        def classify_and_transform(match: re.Match) -> str:
            full_match = match.group(0)
            num_str = match.group(1)
            unit_str = match.group(2) or ""
            start, end = match.span()

            # Ventana izquierda (últimos 15 caracteres para contexto estructural)
            left_window = sanitized[max(0, start - 15):start].lower().strip().split()
            prev_word = left_window[-1] if left_window else ""

            # Nivel 2: Índices estructurales o normativa (Inmutables)
            if prev_word in self.STRUCTURAL_PREFIXES:
                return full_match

            # Nivel 3: Porcentajes y ratios adimensionales (Invariantes)
            if unit_str in {"%", "‰", "ppm"}:
                return full_match

            # Normalización de punto/coma decimal para cálculo
            val = float(num_str.replace(".", "").replace(",", ".")) if "." in num_str and "," in num_str else float(num_str.replace(",", "."))

            # Nivel 4: Contexto No Lineal -> Abstracción simbólica algebraica
            if self._is_nonlinear_clause(sanitized, start, end):
                sym_token = self._get_or_create_bpe_token(full_match)
                return sym_token

            # Nivel 5: Magnitud lineal con unidad -> Escalado reversible
            if unit_str.lower() in self.UNIT_WHITELIST:
                scaled_val = round(val * self._scale_factor, 4)
                u_token = self._get_or_create_unit_token(unit_str)
                return f"~{scaled_val}~ {u_token}"

            return full_match

        sanitized = num_pattern.sub(classify_and_transform, sanitized)
        return sanitized

    def rehydrate_inbound(self, llm_response: str) -> str:
        """
        Fase de Vuelta: Rehidratación determinista en O(1) antes de renderizar.
        """
        restored = llm_response

        # 1. Desescalado numérico inverso (~valor~ U_idx)
        scaled_pattern = re.compile(r"~(\d+(?:\.\d+)?)~(?:\s*(U\d+))?")
        def unscale_number(match: re.Match) -> str:
            scaled_val = float(match.group(1))
            u_token = match.group(2)
            real_val = round(scaled_val / self._scale_factor, 2)
            # Formato limpio sin .0 innecesario si es entero
            formatted_val = f"{real_val:g}" if real_val.is_integer() else f"{real_val:.2f}"
            unit = f" {self._unit_map[u_token]}" if u_token and u_token in self._unit_map else ""
            return f"{formatted_val}{unit}"

        restored = scaled_pattern.sub(unscale_number, restored)

        # 2. Restauración de fechas desplazadas
        def unshift_date(match: re.Match) -> str:
            date_str = match.group(0)
            try:
                dt = datetime.strptime(date_str, "%d/%m/%Y")
                original = dt + timedelta(days=self._epoch_shift_days)
                return original.strftime("%d/%m/%Y")
            except ValueError:
                return date_str

        restored = re.sub(r"\b\d{2}/\d{2}/\d{4}\b", unshift_date, restored)

        # 3. Sustitución inversa de tokens BPE y variables simbólicas
        for token, real_value in self._reverse_map.items():
            restored = restored.replace(token, real_value)

        return restored

    def purge_ram(self) -> None:
        """
        Destrucción volátil al cierre de sesión: limpia diccionarios y claves en RAM.
        """
        for key in list(self._reverse_map.keys()):
            self._reverse_map[key] = "\x00" * len(self._reverse_map[key])
        self._reverse_map.clear()
        self._forward_map.clear()
        self._unit_map.clear()
        self._session_salt = b"\x00" * 32
        self._scale_factor = 0.0
        self._epoch_shift_days = 0


# =====================================================================
# PRUEBA DE EJECUCIÓN EN MEMORIA
# =====================================================================
if __name__ == "__main__":
    # Inicialización de bóveda para una sesión de trabajo
    guard = VolatileRamSanitizer(sensitive_entities=["Iberdrola", "Proyecto Muro"])

    prompt_usuario = (
        "Según el artículo 14, el contrato con Iberdrola firmado el 08/12/2026 "
        "para el Proyecto Muro tiene un presupuesto de 20000 € con un descuento del 15 %. "
        "Además, verifica la disipación térmica si P = 12 A ^ 2 * 4 Ohm."
    )

    # 1. Lo que sale de tu máquina hacia la nube del LLM
    prompt_en_red = guard.sanitize_outbound(prompt_usuario)
    print("--- 1. PAYLOAD ENVIADO AL LLM (CIEGO) ---")
    print(prompt_en_red)

    # 2. Simulación de respuesta razonada del LLM sobre los tokens opacos
    # Extraemos dinámicamente los tokens generados para simular la respuesta exacta del modelo
    t_iberdrola = guard._get_or_create_bpe_token("Iberdrola")
    t_proyecto = guard._get_or_create_bpe_token("Proyecto Muro")
    val_escalado = round(20000 * guard._scale_factor, 4)
    descuento_escalado = round(val_escalado * 0.15, 4)
    neto_escalado = round(val_escalado - descuento_escalado, 4)
    fecha_desplazada = (datetime.strptime("08/12/2026", "%d/%m/%Y") - timedelta(days=guard._epoch_shift_days)).strftime("%d/%m/%Y")

    respuesta_simulada_llm = (
        f"Conforme al artículo 14, para {t_iberdrola} en el {t_proyecto} (fecha {fecha_desplazada}), "
        f"el descuento del 15 % sobre ~{val_escalado}~ U1 es de ~{descuento_escalado}~ U1, "
        f"resultando un neto de ~{neto_escalado}~ U1. Respecto a la ecuación no lineal, "
        f"se mantiene la expresión simbólica."
    )

    print("\n--- 2. RESPUESTA CRUDA DEL LLM ---")
    print(respuesta_simulada_llm)

    # 3. Rehidratación instantánea en tu RAM local
    respuesta_final = guard.rehydrate_inbound(respuesta_simulada_llm)
    print("\n--- 3. RESULTADO REHIDRATADO EN PANTALLA ---")
    print(respuesta_final)

    # 4. Purga criptográfica al cerrar
    guard.purge_ram()