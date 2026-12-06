# DOCUMENTO: 02_Pipeline_Ingesta.md
# PROYECTO: SAARE
# CLASIFICACIÓN: Pipeline de Ingesta Supervisada

## Descripción Técnica
El pipeline de ingesta es el mecanismo de control que garantiza que el *Kernel* de SAARE solo incorpore información validada, certificada e inmutable.

## Flujo Operativo de Validación
1. **Entrada de Candidato:** Recepción de fragmento de datos (chunk) externo.
2. **Auditoría de Contraste:** Comparación lógica vectorial contra la base de evidencia existente. 
   - *Regla:* Contradicción lógica > 15% invalida el ingreso.
3. **Certificación Criptográfica:** Generación de firma SHA-256 sobre el contenido validado y metadatos asociados.
4. **Integración Inmutable:** Escritura del bloque en la partición de solo lectura y actualización del Hash Raíz (Root Fingerprint).
5. **Estado de Confirmación:** Log de auditoría finalizado.