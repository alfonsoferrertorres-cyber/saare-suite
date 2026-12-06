### S.A.A.R.E. L7 — Evaluación semántica ponderada y control determinista de admisión

S.A.A.R.E. L7 se plantea como un sistema de control semántico previo a la inferencia que combina señales estadísticas, evaluación estructural y políticas deterministas de admisión.

**Evaluación semántica ponderada.** El módulo analiza distintas señales, que pueden incluir la similitud vectorial respecto a referencias pertinentes, la suficiencia del contexto y los indicios de contradicción o indeterminación. Estas señales se normalizan y combinan mediante una función de ponderación configurada para el dominio de aplicación.

**Verificación estructural.** Un conjunto de reglas comprueba la presencia y validez de los parámetros obligatorios del expediente. En el ámbito de la propiedad industrial, estos pueden incluir jurisdicción, clases de Niza, fechas relevantes y datos de los signos o registros examinados.

**Control determinista de admisión.** El motor de políticas combina los resultados de la evaluación con las restricciones obligatorias y determina si procede continuar, solicitar aclaraciones, reconstruir la consulta o bloquear la solicitud. Las condiciones críticas de seguridad y admisión se evalúan de forma independiente para evitar que una puntuación global favorable compense un incumplimiento.

**Principio de fallo seguro.** Cuando no puede verificarse una condición indispensable para autorizar la inferencia, el sistema debe impedir la invocación al modelo hasta resolver la condición.

El posible elemento diferencial objeto de evaluación comprende el diseño de las señales, su normalización y ponderación, la interacción con las reglas de admisión y el comportamiento del sistema ante incertidumbre y fallos.

La implementación efectiva, la calibración de los parámetros, el rendimiento y la robustez de estos mecanismos deberán acreditarse mediante inspección del código y pruebas reproducibles. La descripción arquitectónica, por sí sola, no constituye una demostración de novedad, exclusividad ni eficacia.
