---
inclusion: auto
name: dominio-lsc
description: Conceptos de lengua de señas colombiana (LSC), glosas, prototipos, umbral de seña desconocida, deletreo, seña personal y validación comunitaria. Úsalo al trabajar en reconocimiento, enseñanza, práctica o deletreo.
---
# Dominio LSC

- **LSC:** Lengua de Señas Colombiana, reconocida por la Ley 324 de 1996. Tiene gramática propia y
  variaciones regionales. No es una traducción gestual del español.
- **Glosa:** palabra en mayúsculas que representa una seña (YO, DOLOR, CABEZA). Una secuencia de glosas
  no es una frase en español; el LLM la convierte ("YO DOLOR CABEZA" → "Me duele la cabeza").
- **Seña aislada:** una seña delimitada por un botón o por una pausa. El MVP no reconoce señas continuas.
- **Puntos clave:** coordenadas de manos, brazos y cara que entrega MediaPipe Holistic por cuadro.
- **Normalización:** centrar en el punto medio de los hombros, escalar por el ancho de hombros, y para
  cada mano, coordenadas relativas a la muñeca escaladas por el tamaño de la mano.
- **Codificador:** red GRU meta-entrenada (prototypical network) que convierte una seña en un vector de 128.
- **Prototipo:** promedio de los vectores de las grabaciones de una seña. Agregar una seña no reentrena nada.
- **Estados de una seña:** hoy toda seña enseñada queda `validada` al guardarse. El estado `pendiente` y
  `POST /senas/{id}/validar` (2 validaciones de personas sordas distintas al autor) quedan para trabajo futuro.
- **Umbral "no conozco":** distancia coseno mayor a 0,35 al prototipo más cercano (ajustable por configuración).
- **Deletreo:** alfabeto de la LSC con una mano. Letras estáticas se clasifican por cuadro; se emite una letra
  cuando la predicción se mantiene varios cuadros con la mano casi quieta.
- **Seña personal:** seña propia del nombre de una persona, asignada por la comunidad. El deletreo se usa
  sobre todo la primera vez.
- **Versión del codificador:** cada vector guarda `version_codificador`. Si el codificador cambia, los vectores
  se recalculan desde los puntos clave crudos, que siempre se conservan.

## Ética
- Las señas las graba la comunidad sorda; el equipo no inventa señas de LSC. Que la comunidad también las
  valide es trabajo futuro.
- Un gesto del playground no es LSC y nunca se presenta como tal.
