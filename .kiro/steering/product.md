---
inclusion: always
---
# Producto: Señas Vivas

App web de Lengua de Señas Colombiana (LSC) con cinco módulos que comparten un mismo
codificador de señas y un mismo almacén de vectores (Qdrant):

| Módulo | Qué hace |
| --- | --- |
| Conversar | Reconoce señas aisladas, convierte las glosas en una frase en español (LLM) y la lee en voz alta |
| Enseñar | Una persona sorda graba una seña 5 veces; queda disponible para reconocer de inmediato |
| Practicar | Un oyente imita una seña y recibe puntaje y la parte que más difiere |
| Deletreo | Alfabeto de la LSC (letras estáticas) para nombres y presentaciones |
| Playground | Gestos personales asociados a un texto o a una acción de la lista blanca |

## Usuarios
- Personas sordas que usan LSC en citas médicas y ventanillas.
- Oyentes que atienden público (salud, funcionarios, policía) y quieren aprender LSC.
- Usuarios del playground que asocian gestos propios a textos o acciones.

## Principios no negociables
- Nunca se guarda ni se envía video: solo puntos clave del cuerpo. Protege la identidad de quien seña.
- Las señas de LSC solo entran al vocabulario compartido tras validación de la comunidad sorda.
- Los gestos del playground son privados y nunca se mezclan con la LSC (colecciones separadas).
- Ante baja confianza el sistema dice "no conozco esta seña"; nunca adivina.
- Toda la interfaz y los textos al usuario están en español de Colombia.
- Ninguna información llega solo por audio: todo lo que se dice en voz alta también se muestra en pantalla.
- La herramienta no reemplaza intérpretes; sirve para interacciones cortas y para aprender.

## Alcance del MVP (hackathon)
- 20 señas del dominio "cita médica", segmentadas con botón o por pausa.
- Deletreo solo de letras estáticas.
- Playground con 4 tipos de acción (texto, url, webhook, pipeline) y el pipeline de demo "AYUDA".
- Fuera de alcance: señas continuas, gramática completa, expresiones faciales, avatar, comandos del sistema operativo.
- Trabajo futuro: validación comunitaria (que 2 personas sordas distintas al autor validen cada seña antes de
  reconocerla). Por ahora toda seña enseñada queda `validada` al guardarse.

## Mensaje del pitch
"Los trabajos anteriores entregan un modelo terminado; nosotros entregamos uno que la comunidad sorda sigue construyendo."
