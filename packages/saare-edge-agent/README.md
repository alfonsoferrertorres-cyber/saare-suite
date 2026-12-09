# S.A.A.R.E. / MS3V — Nodo Local de Sanitización Cifrada en RAM (Zero-Disk)

**Autoría:** Alfonso Ferrer Torres — Gabinete Técnico Comercial MS3V  
**Protocolo:** S.A.A.R.E. / MS3V-RECON-VALID-2026-ALF-0521  

## Contenido del Paquete
- `saare_vault.py`: Bóveda volátil de sesión (`SessionVault`) con secretos efímeros CSPRNG, bloqueo de paginación en RAM (`mlockall` / `SetProcessWorkingSetSize`), mapeo HMAC-SHA256 BPE y purga determinista (`zero-fill`).
- `saare_scanner.py`: Escáner léxico determinista ex-ante (`OutboundScanner`) con cascada de precedencia de 5 niveles, desplazamiento temporal afín, detección de no linealidad por cláusula y escalado lineal reversible.
- `saare_stream.py`: Rehidratador en streaming (`StreamRehydratorGate`) con búfer deslizante de retención mínima y compuerta de cuarentena anti-exfiltración (`![...](...)` y URLs dinámicas).
- `saare_proxy.py`: Proxy HTTP local en bucle invertido (`127.0.0.1`) y banco de pruebas integral (`--test`).

## Ejecución Rápida (Sin dependencias externas)
1. Ejecutar prueba integral en memoria RAM:
   ```bash
   python saare_proxy.py --test
   ```
2. Iniciar proxy local en bucle invertido (puerto 8787):
   ```bash
   python saare_proxy.py --serve --port 8787
   ```
3. Purgar sesión activa en RAM mediante petición HTTP:
   ```bash
   curl -X DELETE http://127.0.0.1:8787 -H "X-Saare-Session-ID: default"
   ```
