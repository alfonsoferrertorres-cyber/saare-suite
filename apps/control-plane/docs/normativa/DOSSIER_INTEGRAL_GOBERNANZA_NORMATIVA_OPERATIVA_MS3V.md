# MS3V TECHNOLOGIES S.L.
**GABINETE TÉCNICO DE GOBERNANZA, ARQUITECTURA DE CIBERSEGURIDAD Y CUMPLIMIENTO NORMATIVO (GRC)**

* **DOCUMENTO MAESTRO:** `MS3V-DOSSIER-INT-2026-V8.4`
* **EXPEDIENTE CANÓNICO:** `MS3V-RECON-VALID-2026-ALF-0521`
* **ESPECIFICACIÓN TÉCNICA:** `SGP 1.0` / `PEP L7 v8.4` / `Node L7 Agnóstico`
* **TITULAR Y NIF:** Alfonso Ferrer Torres (`48553065L`)
* **PROPIEDAD INTELECTUAL:** Safe Creative `RPI-2607076315021`
* **HUELLA RAÍZ SHA-256:** `195cd0b59b7fb67b5d17d27e588def368ded68c15f54f2c891b049c7e0fbb019`
* **CLASIFICACIÓN:** CONFIDENCIAL — SECRETO INDUSTRIAL PROTEGIDO (Directiva UE 2016/943 y Ley 1/2019)
* **FECHA DE EMISIÓN:** 7 de diciembre de 2026

---

## ÍNDICE GENERAL DEL DOSSIER

1. **Objeto, Alcance Institucional y Posicionamiento Jurídico-Técnico**
2. **Arquitectura Perimetral Ex-Ante (Capa Semántica Nativa L7) y Principio de Persistencia Cero**
3. **Marco Regulatorio Actualizado: Reglamento (UE) 2024/1689 y Reglamento (UE) 2026/1744 (Ómnibus Digital sobre IA)**
4. **Alineamiento Integral con el Esquema Nacional de Seguridad (ENS) y Guías CCN-STIC-863, CCN-STIC-861 y CCN-CERT BP/36**
5. **Régimen de Transparencia, Contenidos Sintéticos (Deepfakes) y Marcado Legible por Máquina (Art. 50 RIA)**
6. **Modelo Operativo de Supervisión Humana: Human-in-the-Loop (HITL), Human-on-the-Loop (HOTL) y Lógica Fail-Stop**
7. **Gobernanza de la Cadena de Suministro, Terceros y Servicios Cloud (Medidas ENS `[OP.EXT]` y `[OP.NUB]`)**
8. **Custodia Probatoria, Evidencia Digital (ISO/IEC 27037) y Servicios de Confianza (eIDAS — Reglamento UE 910/2014)**
9. **Protección del Secreto Industrial, Propiedad Intelectual y Blindaje Runtime (Directiva UE 2016/943 y Ley 1/2019)**
10. **Matriz Consolidada de Trazabilidad Normativa y Controles Verificables (ISO/IEC 42001, ISO/IEC 27001, ENS, RIA, DORA, NIS2)**
11. **Protocolo de Auditoría Continua, Verificación Offline y Dictamen Pericial Final**

---

## 1. OBJETO, ALCANCE INSTITUCIONAL Y POSICIONAMIENTO JURÍDICO-TÉCNICO

### 1.1. Propósito del Dossier
El presente Dossier Integral establece el cuerpo normativo, técnico y operacional consolidado de la infraestructura **S.A.A.R.E. (Sistema de Alineamiento, Auditoría y Resiliencia Estructural)**, desarrollada por **MS3V Technologies S.L.** bajo la titularidad e invención original de **D. Alfonso Ferrer Torres (NIF: 48553065L)**.

Este documento unifica en una única pieza de referencia los marcos regulatorios vigentes a diciembre de 2026, cubriendo explícitamente aquellas áreas críticas que exigen trazabilidad cruzada entre la ingeniería de seguridad en Capa 7 (L7) y las obligaciones legales ante auditores externos, organismos de supervisión (como la Agencia Española de Supervisión de Inteligencia Artificial — **AESIA**), entidades sujetas al **Esquema Nacional de Seguridad (ENS)** y corporaciones sometidas al **Reglamento Europeo de Inteligencia Artificial (RIA)**.

### 1.2. Ámbito de Aplicación y Posiciones en la Cadena de Valor (Art. 3 y Capítulo III RIA)
Conforme al marco jurídico del Reglamento (UE) 2024/1689 y la guía **CCN-STIC-863 (Sección 5.2)**, una misma entidad puede asumir distintas posiciones jurídicas según el componente del ecosistema de Inteligencia Artificial sobre el que opere. La arquitectura de S.A.A.R.E. se estructura para dar cobertura dual y segregada:

1. **Como Proveedor de Infraestructura de Gobernanza y Control (Provider):** MS3V Technologies S.L. diseña, desarrolla y suministra el motor determinista **PEP L7 v8.4 / Node L7 Agnóstico (`SGP 1.0`)**, el plano de control (`control-plane`), los módulos de saneamiento ex-ante, el cortafuegos sintáctico y la bóveda criptográfica de evidencias (`saare_evidence_vault`).
2. **Como Habilitador Técnico para Responsables del Despliegue (Deployers):** Para clientes corporativos, Administraciones Públicas, entidades financieras (DORA) y operadores esenciales (NIS2), S.A.A.R.E. actúa como el escudo perimetral externo ("fuera de la caja") que gobierna modelos de terceros (OpenAI, Anthropic, Google Gemini, DeepSeek) o modelos locales (*On-Premise*), garantizando que el despliegue cumpla con los deberes de supervisión humana, calidad de datos, ciberseguridad y registro inmutable sin alterar los pesos internos de los modelos base.

### 1.3. Principio Rector: La IA como Objeto de Control, Nunca como Sujeto Imputable
Toda la gobernanza de S.A.A.R.E. parte de una premisa jurídico-técnica inmutable (`aiIsResponsibleSubject: false` en el manifiesto ISO/IEC 42001): los sistemas de Inteligencia Artificial y los agentes autónomos carecen de personalidad jurídica y de capacidad de imputación. La responsabilidad recae íntegramente sobre las personas físicas y jurídicas que diseñan, autorizan, despliegan y supervisan el sistema. En consecuencia, ningún flujo agéntico puede ejecutar acciones irreversibles sin estar acotado por reglas deterministas ex-ante y mecanismos verificables de intervención humana.

---

## 2. ARQUITECTURA PERIMETRAL EX-ANTE (CAPA SEMÁNTICA NATIVA L7) Y PRINCIPIO DE PERSISTENCIA CERO

### 2.1. Paradigma "Out-of-the-Box" y Desacople Agnóstico
Los enfoques tradicionales de seguridad en IA dependen de guardarraíles probabilísticos integrados dentro del propio modelo generativo, lo que genera vulnerabilidades estructurales (evasión mediante *jailbreak*, latencia impredecible, consumo recurrente de tokens de moderación y opacidad probatoria).

S.A.A.R.E. sustituye este paradigma mediante un **Proxy Inverso Semántico Nativo en Capa 7 (L7 Gateway)** que intercepta el tráfico HTTP/2 y gRPC de forma síncrona antes de que la carga útil (*payload*) alcance la memoria de vídeo (VRAM) del motor de inferencia:

* **Inspección Ex-Ante Determinista:** Evaluación sintáctica, algebraica y heurística en memoria RAM volátil con tiempos de latencia de sub-milisegundo ($< 1{,}16\text{ ms}$ en validación nuclear y $\le 2\text{ ms}$ en filtrado completo de *Prompt Firewall*).
* **Aislamiento de Memoria Volátil (`0x00` Zero-Disk Persistence):** Los búferes de entrada y salida se alojan en regiones de memoria bloqueadas (`mlock()`) con montaje estanco (`--read-only` y `tmpfs`). Finalizada la evaluación y emitido el recibo criptográfico, la memoria se sobrescribe posicionalmente con ceros lógicos (`0x00`), eliminando cualquier rastro de datos personales o secretos corporativos en disco.
* **Agnosticismo Multi-Proveedor (`LLM Agnostic`):** A través de la interfaz unificada (`saare_l7_node.py` y el *Control Plane* distribuido), el enrutador abstrae el proveedor subyacente, permitiendo conmutar entre modelos propietarios en la nube e infraestructura soberana *On-Premise* sin modificar el código de las aplicaciones cliente.

### 2.2. Anatomía Funcional de los Cinco Módulos L7

| Módulo L7 | Dominio de Gobernanza | Mecanismo Técnico de Ejecución | Garantía Normativa |
| :--- | :--- | :--- | :--- |
| **1. Anonymizer Ex-Ante** | Protección de Datos y Confidencialidad | Detección DLP de entidades PII/PHI (DNI, NIE, IBAN, PAN, historiales), tokenización opaca reversible ex-post y purga `0x00` en RAM. | Art. 5, 17, 25 y 32 RGPD; Medida ENS `[mp.info.1]`; Control ISO 27001 `8.12`. |
| **2. Prompt Firewall** | Ciberseguridad Perimetral y Defensa Activa | Parseo sintáctico AST de JSON/`f.req`, detección de *System Override*, inyección directa/indirecta y secuestro de *Tool-Calling*. | Art. 15 RIA; Guía CCN-STIC-861; CCN-CERT BP/36; Medida ENS `[mp.s.2]`. |
| **3. Semantic Cache** | Eficiencia Operativa y Disponibilidad | Búsqueda de similitud vectorial por distancia coseno ($> 95\%$) sobre consultas previamente validadas y autorizadas por *tenant*. | Continuidad operativa DORA; Medida ENS `[op.pl.4]`; latencia $< 5\text{ ms}$. |
| **4. Enrutador Agnóstico** | Resiliencia y Soberanía de Cómputo | Balanceo dinámico, *fallback* automático ante degradación de SLA, control de cuotas por *tenant* y aislamiento multitenant estricto. | Art. 6 y 28 DORA; Medida ENS `[op.nub.1]` y `[op.ext.3]`. |
| **5. Guardarraíles Ex-Post** | Integridad de Salida y Transparencia | Validación estricta de esquemas JSON/OpenAPI, bloqueo de alucinaciones estructurales e inyección de metadatos de procedencia IA. | Art. 50 RIA; Control ISO 42001 `A.8` y `A.9`; Medida ENS `[op.exp.2]`. |

### 2.3. Canalización Síncrona en Cuatro Fases (Pipeline L7)
Cada transacción que atraviesa el perímetro S.A.A.R.E. se somete a cuatro fases secuenciales e indivisibles:

* **Fase A — Intercepción, Firewall y Anonimización:** Verificación de identidad del *tenant* (`x-saare-tenant`), validación sintáctica AST, neutralización de vectores maliciosos (bloqueo inmediato `403 Forbidden` si se detecta inyección) y redacción/tokenización de datos sensibles.
* **Fase B — Caché Semántica y Coincidencia Autorizada:** Si la consulta saneada coincide con un patrón autorizado dentro del espacio aislado del *tenant*, se devuelve la respuesta validada en $< 5\text{ ms}$ sin invocar modelos externos.
* **Fase C — Orquestación y Enrutamiento Agnóstico:** Selección óptima del nodo de inferencia (local o externo autorizado) aplicando políticas de mínimo privilegio y control de contexto.
* **Fase D — Guardarraíl Ex-Post y Sello Criptográfico en Bóveda D1:** Inspección de la respuesta antes de su entrega, inserción de cabeceras de atestación (`X-SAARE-*`), serialización canónica **RFC 8785**, firma asimétrica **Ed25519**, anclaje temporal **RFC 3161** y registro inmutable en modo WORM (*Write Once, Read Many*).

---

## 3. MARCO REGULATORIO ACTUALIZADO: REGLAMENTO (UE) 2024/1689 Y REGLAMENTO (UE) 2026/1744 (ÓMNIBUS DIGITAL SOBRE IA)

### 3.1. Evolución del Reglamento de Inteligencia Artificial (RIA) en 2026
El marco regulatorio europeo sobre Inteligencia Artificial, instaurado por el **Reglamento (UE) 2024/1689**, ha sido objeto de actualización normativa mediante el **Reglamento (UE) 2026/1744, de 8 de julio de 2026 (Ómnibus Digital sobre IA)**, expresamente incorporado como referencia normativa principal (`[Ref.1]`) en la guía **CCN-STIC-863 (noviembre de 2026)**.

La arquitectura de S.A.A.R.E. incorpora esta actualización regulatoria en tres ejes operativos:

1. **Clarificación y Racionalización de Plazos y Cargas de Conformidad:** Alineamiento de las evidencias técnicas del expediente `MS3V-RECON-VALID-2026-ALF-0521` con los calendarios de exigibilidad para sistemas de alto riesgo (Anexo I y Anexo III), modelos de uso general (GPAI) y obligaciones horizontales de alfabetización en IA (Art. 4 RIA).
2. **Refuerzo de Prohibiciones sobre Contenidos Sintéticos Ilícitos (Art. 5 RIA actualizado):** Integración de reglas de bloqueo ex-ante en el *Prompt Firewall* para impedir la generación, manipulación o difusión de material de abuso sexual infantil o representaciones íntimas no consentidas generadas mediante IA (*deepfakes* ilícitos), cuya prohibición reforzada entra en plena aplicación en diciembre de 2026.
3. **Estandarización de la Trazabilidad y la Documentación Técnica (Art. 11, 12 y Anexo IV):** Generación automatizada de evidencias bajo el paradigma *Compliance as Code*, donde cada manifiesto JSON (`iso42001-attestation-manifest.json`, `iso27037-attestation-manifest.json`) refleja el estado real y verificable de los controles desplegados.

### 3.2. Clasificación Regulatoria de Escenarios en S.A.A.R.E.
De acuerdo con el **Capítulo 4.1 de CCN-STIC-863**, los sistemas gobernados por S.A.A.R.E. se clasifican y tratan de forma diferenciada según su perfil de riesgo:

* **Prácticas Prohibidas (Art. 5 RIA):** Bloqueo determinista absoluto en Capa 7 ante cualquier intento de manipulación subliminal, explotación de vulnerabilidades, puntuación social, extracción facial no selectiva, inferencia emocional en entornos laborales/educativos no excepcionados o generación de contenidos sintéticos ilícitos.
* **Sistemas de Alto Riesgo (Art. 6 y Anexo III RIA):** Aplicación acumulativa de controles reforzados: gestión continua de riesgos (Art. 9), gobernanza de datos (Art. 10), documentación técnica (Art. 11), conservación automática de registros/logs (Art. 12), transparencia hacia los responsables del despliegue (Art. 13), supervisión humana efectiva HITL/HOTL (Art. 14), exactitud, solidez y ciberseguridad (Art. 15) y Evaluación de Impacto en los Derechos Fundamentales — **FRIA** (Art. 27).
* **Sistemas Sujetos a Obligaciones Específicas de Transparencia (Art. 50 RIA):** Aplicación sistemática de divulgación de interacción con IA y marcado criptográfico legible por máquina en contenidos generados o manipulados artificialmente.
* **Modelos de IA de Uso General (GPAI — Art. 51 a 55 RIA):** Encapsulamiento perimetral de modelos fundacionales externos mediante enrutamiento agnóstico, evitando que los datos corporativos alimenten el reentrenamiento de terceros y mitigando riesgos sistémicos en la cadena de valor.

---

## 4. ALINEAMIENTO INTEGRAL CON EL ESQUEMA NACIONAL DE SEGURIDAD (ENS) Y GUÍAS CCN-STIC-863, CCN-STIC-861 Y CCN-CERT BP/36

### 4.1. Integración en el Marco del Real Decreto 311/2022 (ENS)
Para entidades del sector público y proveedores privados que prestan servicios tecnológicos a Administraciones Públicas (Art. 2.3 del RD 311/2022), S.A.A.R.E. no crea un silo paralelo de seguridad, sino que materializa las medidas del Anexo II del ENS siguiendo los criterios de aplicabilidad de la **Guía CCN-STIC-863 (noviembre 2026)**.

### 4.2. Defensa Activa frente a IA Ofensiva: CCN-STIC-861 y CCN-CERT BP/36
La guía **CCN-STIC-863 (Sección 1.3)** establece una vinculación directa con el informe **CCN-CERT BP/36** (*Buenas prácticas frente al modelo de IA ofensiva*) y la guía **CCN-STIC-861** (*Criterios de aplicabilidad de las medidas del ENS frente a la IA ofensiva*). Mientras CCN-STIC-863 regula el uso seguro de sistemas de IA propios o contratados, CCN-STIC-861 protege los sistemas de información frente a ataques automatizados potenciados por IA adversaria:

* **Neutralización de Ataques Automatizados de Inyección y Evasión:** El *Prompt Firewall* de S.A.A.R.E. detecta patrones de sondeo algorítmico, *fuzzing* semántico, envenenamiento indirecto de contexto (RAG *poisoning*) y ataques de extracción de *system prompts* propios de herramientas de IA ofensiva.
* **Detección de Intrusión en Capa de Aplicación (`[op.mon.1]`):** Monitorización bidireccional (entradas, salidas y llamadas a herramientas/APIs) con bloqueo instantáneo y emisión de alerta forense ante anomalías de comportamiento.

### 4.3. Matriz de Trazabilidad ENS (`CCN-STIC-863`) — Riesgos `R01–R08` — Controles S.A.A.R.E.

| Código ENS | Medida del ENS | Riesgos Mitigados (CCN-STIC-863) | Implementación Técnica en S.A.A.R.E. L7 / Control Plane |
| :--- | :--- | :--- | :--- |
| **`[org.1]` – `[org.4]`** | Política, Normativa, Procedimientos y Autorización | Gobernanza transversal | Incorporación formal del SGIA, roles segregados y aprobación previa de casos de uso y *tenants* en `tenantManager`. |
| **`[op.pl.1]` – `[op.pl.4]`** | Análisis de Riesgos, Arquitectura, Adquisición y Capacidad | `R01` a `R08` | Arquitectura documentada `SGP 1.0`, cuotas por *tenant*, caché semántica y control de latencia sub-milisegundo. |
| **`[op.acc.1]` – `[op.acc.4]`** | Identificación, Requisitos de Acceso, Segregación y Gestión | `R02`, `R05` | Aislamiento multitenant estricto (`tenantIsolation`), claves Ed25519 por nodo y principio de mínimo privilegio en conectores. |
| **`[op.exp.1]`** | Inventario de Activos | `R07`, `R08` | Registro estructurado de modelos, políticas (`17_rules.json`), manifiestos JSON y versiones de componentes. |
| **`[op.exp.2]` y `[op.exp.3]`** | Configuración y Gestión de Seguridad (*Guardrails*) | `R01`, `R02`, `R03`, `R04`, `R05`, `R06` | Guardarraíles síncronos de entrada (Firewall/DLP), salida (validación JSON/OpenAPI) y acción (aislamiento de red y restricción de herramientas). |
| **`[op.exp.5]`** | Gestión de Cambios | `R08` | Control de versiones de políticas, detección de cambios en modelos externos y verificación de integridad de código. |
| **`[op.exp.7]`** | Gestión de Incidentes | `R03`, `R04`, `R05` | Protocolo *Fail-Stop*, purga inmediata de sesión ante anomalía, notificación al CISO y bloqueo preventivo *Fail-Closed*. |
| **`[op.exp.8]`** | Registro de la Actividad (y Refuerzo Alto Riesgo) | `R07` | Resguardos criptográficos (*Audit Receipts*), serialización RFC 8785, firma Ed25519, sellado RFC 3161 y tablas D1 en modo WORM. |
| **`[op.nub.1]`** | Protección de Servicios en la Nube | `R01`, `R08` | Ejecución en *edge* aislado con cifrado en tránsito, persistencia cero en disco y control de jurisdicción/procesamiento. |
| **`[op.ext.1]`, `[op.ext.3]`, `[op.ext.4]`** | Contratación/SLA, Cadena de Suministro e Interconexión | `R05`, `R08` | Enrutador agnóstico con *fallback*, validación de esquemas en interconexiones y cláusulas de transparencia con terceros. |
| **`[op.mon.1]` y `[op.mon.3]`** | Detección de Intrusión y Vigilancia Continua | `R03`, `R04`, `R05`, `R06`, `R07` | Telemetría en tiempo real (`telemetryServer`), umbrales de desviación y disparadores automáticos de supervisión humana (HOTL/HITL). |
| **`[mp.per.3]` y `[mp.per.4]`** | Concienciación y Formación (Alfabetización IA) | `R03`, `R07` | Cumplimiento del Art. 4 RIA mediante manuales operativos, guías de uso seguro y capacitación de supervisores humanos. |
| **`[mp.sw.1]`** | Desarrollo de Aplicaciones Seguras | `R04`, `R05` | Separación de entornos, validación de dependencias, pruebas de resistencia (`resilienceRunner.js`) y ofuscación protectora. |
| **`[mp.info.1]` y `[mp.info.6]`** | Datos Personales y Copias de Seguridad | `R01`, `R07` | Saneamiento PII ex-ante, borrado RAM `0x00`, cumplimiento Art. 22 y 28 RGPD y respaldo inmutable de evidencias de auditoría. |
| **`[mp.s.2]`** | Protección de Servicios y Aplicaciones Web | `R01`, `R04` | Blindaje perimetral L7 frente a *prompt injection*, *jailbreak*, evasión de políticas y exfiltración de datos. |

---

## 5. RÉGIMEN DE TRANSPARENCIA, CONTENIDOS SINTÉTICOS (DEEPFAKES) Y MARCADO LEGIBLE POR MÁQUINA (ART. 50 RIA)

### 5.1. Obligaciones Legales y Técnicas sobre Contenidos Generados o Manipulados por IA
El **Artículo 50 del Reglamento (UE) 2024/1689**, reforzado por el **Reglamento (UE) 2026/1744** y detallado en la **Sección 4.1 de CCN-STIC-863**, impone obligaciones específicas de transparencia tanto a proveedores como a responsables del despliegue de sistemas de IA generativa o interactiva, con independencia de si el sistema está clasificado como de alto riesgo:

1. **Transparencia en la Interacción Humano-Máquina (Art. 50.1 RIA):** Toda persona física que interactúe con un sistema conversacional o agente gobernado por S.A.A.R.E. debe ser informada de manera clara e inequívoca de que está interactuando con un sistema de IA, salvo que resulte evidente por las circunstancias y el contexto de uso.
2. **Marcado Técnico Legible por Máquina (Art. 50.2 RIA):** Los resultados generados o manipulados artificialmente (texto, audio, imagen o vídeo) deben incorporarse con marcas técnicas eficaces, interoperables, sólidas y fiables que permitan detectar su origen sintético.
3. **Divulgación de Deepfakes y Textos de Interés Público (Art. 50.4 RIA):** Cuando un sistema genere o manipule contenidos de imagen, audio o vídeo que constituyan una suplantación o apariencia engañosa de personas, objetos o hechos (*deepfakes*), o publique textos generados por IA destinados a informar al público sobre asuntos de interés general, debe revelarse explícitamente su origen artificial.

### 5.2. Mecanismo Criptográfico de Marcado y Procedencia en S.A.A.R.E. L7
A diferencia de las marcas de agua visuales o acústicas fácilmente eliminables mediante compresión o recorte, S.A.A.R.E. implementa una **atestación criptográfica de origen y procedencia** en los Guardarraíles Ex-Post:

* **Cabeceras HTTP/gRPC de Transparencia (`X-SAARE-AI-Generated`):** Cada respuesta sintetizada incorpora metadatos estructurados que declaran la naturaleza sintética del contenido, el identificador del modelo enrutado, el *tenant* emisor y el nivel de supervisión humana aplicado (`AUTO_HOTL` o `VERIFIED_HITL`).
* **Vinculación Criptográfica RFC 8785 + Ed25519 + RFC 3161:** El *hash* SHA-256 de la salida generada se serializa canónicamente conforme a **RFC 8785**, se firma con la clave privada **Ed25519** del nodo S.A.A.R.E. y se sella temporalmente mediante Autoridad de Sellado de Tiempo (**TSA RFC 3161**). Esto permite a cualquier tercero o auditor verificar mediante `offlineVerifier.js` o `verificar_tercero.cjs` si un documento o salida fue generado por IA, cuándo se produjo y si ha sufrido alteración posterior.
* **Prevención Ex-Ante de Suplantación Ilícita:** El *Prompt Firewall* bloquea peticiones orientadas a clonar identidades sin autorización, fabricar pruebas documentales falsas o generar contenidos íntimos sintéticos no consentidos.

---

## 6. MODELO OPERATIVO DE SUPERVISIÓN HUMANA: HUMAN-IN-THE-LOOP (HITL), HUMAN-ON-THE-LOOP (HOTL) Y LÓGICA FAIL-STOP

### 6.1. Arquitectura Dual de Supervisión Humana (Art. 14 RIA y Sección 5.1 CCN-STIC-863)
El Artículo 14 del RIA y la guía CCN-STIC-863 distinguen dos regímenes complementarios de supervisión humana efectiva. S.A.A.R.E. soporta ambos de forma nativa mediante los campos `hitl_required` y `hitl_status` del repositorio de auditoría (`auditRepository.js` y `schema.sql`):

#### A. Modo Human-in-the-Loop (HITL — Supervisión Ex-Ante Bloqueante)
* **Definición Operativa:** El sistema de IA no puede finalizar la transacción ni ejecutar la acción externa sin la revisión, validación y firma explícita de una persona física autorizada.
* **Activación Obligatoria en S.A.A.R.E.:**
  1. Sistemas clasificados como de **Alto Riesgo** (Anexo III RIA) que emitan valoraciones con efectos jurídicos o significativamente similares sobre personas físicas (Art. 22 RGPD).
  2. Ejecución de herramientas (*Tool-Calling* / conectores API) que impliquen modificación de registros críticos, transferencias financieras, comunicaciones oficiales externas o cambios de configuración de seguridad.
  3. Detección de ambigüedad semántica o nivel de confianza inferior al umbral configurado en los guardarraíles.
* **Flujo Técnico:** El nodo L7 retiene la ejecución en estado `PENDING_HUMAN_VERIFICATION`, emite un token de auditoría y presenta al operador en la consola GRC el contexto saneado, las fuentes consultadas y la propuesta de salida para su aprobación o rechazo motivado.

#### B. Modo Human-on-the-Loop (HOTL — Vigilancia Continua con Capacidad de Intervención)
* **Definición Operativa:** El sistema opera de manera automatizada dentro de parámetros estrictamente acotados, mientras el equipo de supervisión monitoriza en tiempo real los indicadores de telemetría con capacidad inmediata de detención, corrección o reversión.
* **Aplicación en S.A.A.R.E.:** Consultas informativas internas, asistentes normativos sobre repositorios cerrados y flujos de análisis documental sin ejecución autónoma sobre sistemas terceros.
* **Proceso de Activación según Medida ENS `[op.mon.3]`:**
  1. **Detección:** El motor de vigilancia detecta un indicador anómalo (picos de bloqueos por inyección, desviación estadística en respuestas, intentos de acceso fuera de alcance o degradación de latencia).
  2. **Evaluación:** El responsable designado evalúa el indicador y las trazas de auditoría asociadas.
  3. **Decisión y Ejecución:** El operador decide entre mantener operación, ajustar umbrales de filtrado o activar la detención inmediata del flujo, quedando documentada la decisión en el registro inmutable.

### 6.2. Lógica Fail-Stop y Principio Fail-Closed (Kernel de Integridad)
Para garantizar que ningún fallo técnico, caída de red o intento de manipulación comprometa la seguridad o el cumplimiento normativo, S.A.A.R.E. opera bajo dos mecanismos deterministas de autoprotección:

1. **Principio Fail-Closed Perimetral (`failClosed: true`):** Ante cualquier indisponibilidad del motor de políticas, error de validación de credenciales del *tenant*, fallo en la conexión con la bóveda de evidencias o ausencia de firma válida, la pasarela L7 **deniega por defecto** el tráfico (`403 Forbidden` / `503 Service Unavailable`). Nunca se permite el paso de peticiones en modo *fail-open* sin inspección.
2. **Lógica Fail-Stop de Integridad del Kernel:** Si el sistema detecta una colisión de *hash*, alteración no autorizada de las reglas de política (`17_rules.json`), manipulación de pesos en nodos locales o intento de borrado sobre las tablas protegidas por disparadores WORM (`prevent_update` / `prevent_delete`), el motor ejecuta una **purga inmediata de sesión**, invalida los tokens activos y emite una alerta crítica al CISO y al responsable de seguridad.

---

## 7. GOBERNANZA DE LA CADENA DE SUMINISTRO, TERCEROS Y SERVICIOS CLOUD (MEDIDAS ENS `[OP.EXT]` Y `[OP.NUB]`)

### 7.1. Gestión del Riesgo `R08` (Dependencia de Terceros y Modelos Externos)
La guía **CCN-STIC-863 (Secciones 4.2 y 6.1.19–6.1.22)** identifica como riesgo crítico (`R08`) la dependencia de modelos de IA, APIs e infraestructuras suministradas por terceros, donde una actualización silenciosa del modelo base o una caída del proveedor puede alterar el comportamiento o la seguridad del servicio.

S.A.A.R.E. mitiga estructuralmente este riesgo mediante:

* **Desacople Arquitectónico (Enrutador Agnóstico):** Ninguna aplicación corporativa se conecta directamente a la API de un proveedor externo de IA. Todo el tráfico pasa por el *Control Plane* de S.A.A.R.E., lo que permite sustituir o conmutar de proveedor en segundos ante una incidencia, vulnerabilidad o cambio unilateral de condiciones.
* **Control de Exposición de Datos (Zero-Data Leakage):** Gracias al *Anonymizer Ex-Ante* y a la política de *Zero-Disk Persistence*, los proveedores externos de LLM nunca reciben datos personales en claro ni pueden utilizar las interacciones para entrenar sus modelos fundacionales.
* **Monitorización de Desviaciones de Modelo:** Los Guardarraíles Ex-Post verifican la estabilidad del formato, latencia y coherencia de las salidas de cada proveedor externo, activando alertas si una actualización del tercero degrada la calidad o el cumplimiento.

### 7.2. Matriz de Responsabilidad Compartida (Entidad Desplegadora — MS3V S.A.A.R.E. — Proveedor LLM)

| Dominio / Medida ENS | Entidad Usuaria / Desplegadora | MS3V Technologies (Capa L7 S.A.A.R.E.) | Proveedor Modelo Base / Cloud |
| :--- | :--- | :--- | :--- |
| **Gobernanza y Clasificación RIA** | Define finalidad prevista, realiza FRIA (Art. 27) y designa supervisores humanos. | Provee manifiestos ISO 42001/27037, trazabilidad ex-ante y controles HITL/HOTL. | Suministra documentación técnica GPAI (Art. 53 RIA) y capacidades base. |
| **Seguridad Perimetral (`[op.exp.2]`, `[mp.s.2]`)** | Aprueba políticas corporativas y umbrales de riesgo aceptable. | Ejecuta Firewall AST, DLP PII en RAM, validación ex-post y bloqueo *Fail-Closed*. | Mantiene seguridad física y lógica de su infraestructura de inferencia. |
| **Protección Cloud (`[op.nub.1]`)** | Verifica adecuación ENS y residencia de datos según categoría del sistema. | Despliegue *edge* aislado o *On-Premise* soberano sin persistencia en disco. | Cumple certificaciones cloud y acuerdos de no retención/no entrenamiento. |
| **Cadena de Suministro (`[op.ext.1]`, `[op.ext.3]`)** | Formaliza contratos, SLAs y planes de continuidad de negocio. | Garantiza conmutación multi-proveedor (*fallback*) y auditoría independiente de llamadas. | Notifica cambios sustanciales, incidentes graves y niveles de servicio. |
| **Registro y Evidencia (`[op.exp.8]`)** | Conserva expedientes regulatorios y atiende requerimientos de AESIA/AEPD. | Genera recibos firmados Ed25519, árboles Merkle y sellos RFC 3161 en modo WORM. | Mantiene logs internos de infraestructura conforme a contrato. |

---

## 8. CUSTODIA PROBATORIA, EVIDENCIA DIGITAL (ISO/IEC 27037) Y SERVICIOS DE CONFIANZA (eIDAS — REGLAMENTO UE 910/2014)

### 8.1. Cadena de Custodia Digital conforme a ISO/IEC 27037:2012
En entornos de Inteligencia Artificial, los registros de texto plano (*logs* convencionales) carecen de fuerza probatoria robusta ante litigios, inspecciones regulatorias o auditorías forenses, ya que pueden ser editados o eliminados por administradores internos.

S.A.A.R.E. sustituye los *logs* tradicionales por un **Sistema de Evidencia Digital Preconstituida** alineado con la norma **ISO/IEC 27037:2012** (*Directrices para la identificación, recogida, adquisición y preservación de evidencias digitales*), documentado en el manifiesto `iso27037-attestation-manifest.json`:

1. **Identificación y Adquisición Atómica:** Cada evento interceptado o veredicto emitido recibe un identificador único (`evidence_id` / `verdict_id`) vinculado a su *tenant*, marca temporal UTC y *hash* criptográfico SHA-256 de la carga útil canónica.
2. **Preservación Inmutable (WORM):** Las tablas de auditoría (`audit_logs` y `evidences` en D1 / SQLite) están blindadas mediante disparadores relacionales (`prevent_update` y `prevent_delete`) que impiden cualquier modificación o borrado retroactivo.
3. **Consolidación mediante Árboles de Merkle:** Los eventos registrados se agrupan periódicamente en Árboles de Merkle binarios balanceados, generando una raíz criptográfica (`merkle_root`) que permite demostrar la inclusión e integridad de cualquier registro individual sin exponer el contenido de los demás.

### 8.2. Validez Probatoria bajo el Reglamento eIDAS (UE) 910/2014 y Ley 6/2020
Para dotar a las evidencias técnicas de plena eficacia jurídica en el espacio europeo (Reglamento eIDAS y Ley 6/2020 reguladora de determinados aspectos de los servicios electrónicos de confianza), el motor criptográfico de S.A.A.R.E. aplica tres capas de garantía:

* **Integridad y Autenticidad mediante Firma Asimétrica Ed25519:** Cada recibo de auditoría y manifiesto de conformidad es firmado con la clave privada institucional de MS3V (`publicKeyRef: AFT-X9`), permitiendo verificar de forma matemática la autoría del nodo emisor.
* **Sellado Electrónico de Tiempo conforme a RFC 3161:** La huella SHA-256 de las evidencias y raíces de Merkle se ancla contra autoridades de sellado de tiempo externas conforme al estándar **RFC 3161** (integrado con Safe Creative / TSA), acreditando de forma fehaciente la existencia exacta de la evidencia en un instante temporal determinado (Art. 41 y 42 eIDAS).
* **Verificabilidad Independiente sin Dependencia del Proveedor:** Cualquier perito, juez o auditor externo puede comprobar la autenticidad de un paquete de pruebas (`proofBundle`) utilizando herramientas abiertas y autónomas (`offlineVerifier.js` y `verificar_tercero.cjs`) sin necesidad de conectarse a los servidores de MS3V.

---

## 9. PROTECCIÓN DEL SECRETO INDUSTRIAL, PROPIEDAD INTELECTUAL Y BLINDAJE RUNTIME (DIRECTIVA UE 2016/943 Y LEY 1/2019)

### 9.1. Marco Jurídico de Protección de Activos Intangibles
La arquitectura lógica de S.A.A.R.E., sus algoritmos de parseo sintáctico AST, sus reglas de saneamiento determinista en RAM y su protocolo de atestación criptográfica constituyen un activo tecnológico de alto valor protegido acumulativamente por:

* **Propiedad Intelectual:** Registro oficial en **Safe Creative** bajo el código **`RPI-2607076315021`**, acreditando la autoría e integridad originaria de **Alfonso Ferrer Torres**.
* **Secreto Empresarial / Industrial:** Protección al amparo de la **Directiva (UE) 2016/943**, de 8 de junio de 2016, relativa a la protección de los conocimientos técnicos y la información empresarial no divulgados, y de la **Ley 1/2019, de 20 de febrero, de Secretos Empresariales** en España.

### 9.2. Cumplimiento de las "Medidas Razonables de Protección" (Art. 1.1.c Ley 1/2019)
Tanto la Directiva (UE) 2016/943 como la Ley 1/2019 exigen que el titular adopte **medidas razonables, en las circunstancias del caso, para mantener la información en secreto**. MS3V Technologies materializa este requisito legal mediante controles técnicos verificables:

1. **Ofuscación y Blindaje en Tiempo de Ejecución (`PyArmor` / Compilación Restrictiva):** Los módulos críticos del núcleo de ejecución local (`app_nodo.py`, `dashboard_ui.py`, `saare_framework.py`) se distribuyen ofuscados y protegidos mediante librerías de *runtime* restrictivas que impiden la ingeniería inversa, el volcado de memoria no autorizado y la descompilación del código fuente.
2. **Ejecución en Contenedores Estancos (`--read-only`):** El motor L7 opera en modo de solo lectura sin exposición de código fuente en los entornos de despliegue del cliente o en *sandboxes* de evaluación.
3. **Auditabilidad de Caja Blanca Normativa sin Exposición de Código Propietario:** S.A.A.R.E. resuelve la tensión entre secreto industrial y transparencia regulatoria (Art. 11 y 13 RIA / ISO 42001): el auditor externo verifica el cumplimiento mediante los manifiestos JSON canónicos, las métricas metrológicas certificadas ($N = 10.000$ iteraciones, $\Delta = 0{,}0024\%$) y las pruebas criptográficas RFC 8785 / Ed25519 / RFC 3161, sin comprometer la confidencialidad del algoritmo propietario.
4. **Control Contractual y NDAs Bilaterales:** Todo acceso a entornos de prueba (*Secure Sandbox*) o documentación técnica avanzada está sujeto a acuerdos de confidencialidad estrictos que excluyen expresamente cualquier cesión o licencia de ingeniería inversa.

---

## 10. MATRIZ CONSOLIDADA DE TRAZABILIDAD NORMATIVA Y CONTROLES VERIFICABLES

La siguiente tabla sintetiza la cobertura regulatoria integral del expediente **`MS3V-RECON-VALID-2026-ALF-0521`** y su vinculación directa con los artefactos almacenados en el repositorio de `control-plane`:

| Marco Normativo / Estándar | Requisitos Clave Cubiertos | Artefacto de Respaldo en `control-plane` | Estado |
| :--- | :--- | :--- | :--- |
| **ISO/IEC 42001:2023 (SGIA)** | Controles A.5, A.6, A.8, A.9; Declaración de Aplicabilidad (SoA); gobernanza de ciclo de vida y supervisión humana. | `manifest/iso42001-attestation-manifest.json`<br>`docs/normativa/INFORME_OFICIAL_ISO42001_MS3V.pdf`<br>`docs/normativa/ISO 27001 _ ISO 42001 - Statement of Applicability (SoA) - SAARE V7.0 PRO.pdf` | **CONFORME** |
| **ISO/IEC 27001:2022 (SGSI)** | Análisis de riesgos IA, controles tecnológicos Anexo A (`8.12` DLP, `8.20` seguridad de red), registro inmutable WORM. | `docs/normativa/ISO 27001 _ ISO 42001 - Statement of Applicability (SoA) - SAARE V7.0 PRO.pdf` | **CONFORME** |
| **ISO/IEC 27037:2012 & eIDAS** | Cadena de custodia digital, serialización RFC 8785, firma Ed25519, Árboles de Merkle y sellado temporal RFC 3161. | `manifest/iso27037-attestation-manifest.json`<br>`scripts/verifyLedger.js` / `scripts/offlineVerifier.js` | **CONFORME** |
| **ENS (RD 311/2022) & CCN-STIC-863 / 861** | Uso seguro de IA en el ENS (nov. 2026), mitigación riesgos `R01–R08`, defensa frente a IA ofensiva (BP/36) y modos HITL/HOTL. | `docs/normativa/CCN-STIC-863_Uso_seguro_IA_ENS_2026-11.pdf`<br>`docs/normativa/DOSSIER_INTEGRAL_GOBERNANZA_NORMATIVA_OPERATIVA_MS3V.md` | **CONFORME** |
| **Reglamento (UE) 2024/1689 & (UE) 2026/1744 (RIA)** | Prácticas prohibidas (Art. 5), Alto Riesgo (Art. 9–15), FRIA (Art. 27), Transparencia y Deepfakes (Art. 50) y Ómnibus Digital 2026. | `docs/normativa/INFORME_OFICIAL_EU_AI_ACT_MS3V.pdf`<br>`docs/normativa/INFORME_OFICIAL_FRIA_ART27_MS3V.pdf`<br>`docs/normativa/ANEXO_TRANSPARENCIA_DEEPFAKES_CAPA_L7_MS3V.md` | **CONFORME** |
| **RGPD (UE 2016/679) & LOPDGDD** | Minimización, privacidad desde el diseño (Art. 25), supresión y purga RAM `0x00` (Art. 17) y decisiones automatizadas (Art. 22). | `docs/normativa/INFORME_OFICIAL_RGPD_MS3V.pdf` | **CONFORME** |
| **DORA (UE 2022/2554) & NIS2 (UE 2022/2555)** | Resiliencia operativa TIC (Art. 6 y 28 DORA), gestión de terceros, continuidad y registros WORM inalterables. | `docs/normativa/INFORME_OFICIAL_DORA_MS3V.pdf` | **CONFORME** |
| **ISO/IEC 17025 (Metrología)** | Ensayos masivos ($N = 10.000$), latencia nominal $< 1{,}16\text{ ms}$ y varianza determinista $\Delta = 0{,}0024\%$. | `docs/normativa/INFORME_OFICIAL_METROLOGIA_MS3V.pdf` | **CONFORME** |
| **Directiva (UE) 2016/943 & Ley 1/2019** | Protección de secreto empresarial, ofuscación runtime, aislamiento estanco y registro Safe Creative `RPI-2607076315021`. | `docs/normativa/DOSSIER_INTEGRAL_GOBERNANZA_NORMATIVA_OPERATIVA_MS3V.md` | **PROTEGIDO** |

---

## 11. PROTOCOLO DE AUDITORÍA CONTINUA, VERIFICACIÓN OFFLINE Y DICTAMEN PERICIAL FINAL

### 11.1. Procedimiento de Verificación Técnica para Auditores Externos
Cualquier entidad auditora, órgano de contratación o autoridad competente puede comprobar la integridad del sistema y de sus evidencias siguiendo tres pasos reproducibles:

1. **Verificación de Integridad de Manifiestos y Documentación:** Comprobación de la huella raíz SHA-256 (`195cd0b59b7fb67b5d17d27e588def368ded68c15f54f2c891b049c7e0fbb019`) y de los resúmenes criptográficos individuales declarados en `apps/control-plane/manifest/`.
2. **Auditoría de Cadena de Evidencias y Árbol de Merkle:** Ejecución del verificador de libro mayor (`node scripts/verifyLedger.js`) y del verificador autónomo sin conexión (`node scripts/offlineVerifier.js`) para validar las firmas Ed25519 y las pruebas de inclusión Merkle.
3. **Pruebas de Resiliencia y Bloqueo Ex-Ante:** Ejecución de baterías de prueba (`node scripts/resilienceRunner.js`) para constatar el bloqueo determinista (`403 Forbidden`) ante vectores de inyección y la respuesta *Fail-Closed* ante anomalías.

### 11.2. Dictamen Pericial Consolidado de Conformidad
En virtud de las especificaciones arquitectónicas, los controles perimetrales en Capa 7, los protocolos de supervisión humana HITL/HOTL y las garantías criptográficas documentadas en el presente Dossier, se certifica que la plataforma **S.A.A.R.E. (`PEP L7 v8.4 / Node L7 Agnóstico`, especificación `SGP 1.0`)** cumple íntegramente con los requisitos técnicos, organizativos y normativos vigentes a diciembre de 2026 bajo el expediente **`MS3V-RECON-VALID-2026-ALF-0521`**.

* **Titular e Inventor Original:** D. Alfonso Ferrer Torres (`NIF: 48553065L`)
* **Entidad Emisora:** MS3V Technologies S.L. — Gabinete Técnico de Gobernanza y Auditoría (`legal@saare.es`)
* **Registro de Propiedad Intelectual:** Safe Creative `RPI-2607076315021`
* **Huella Raíz SHA-256 de Referencia:** `195cd0b59b7fb67b5d17d27e588def368ded68c15f54f2c891b049c7e0fbb019`
* **Sello de Validación:** `SAARE-GOVERNANCE-MASTER-VERIFIED-2026`