# Requisitos: lsc-core

Dueño: Persona 2 (Backend Traductor). Carpetas: `backend/core/`, `backend/lsc/`, `ml/`.
Entrega a las otras partes: los endpoints de LSC, la función `embed` y el cliente de Qdrant.

## Introducción
Motor de reconocimiento de LSC. Normaliza puntos clave, los convierte en un vector de 128 dimensiones
con un codificador meta-entrenado, los compara con prototipos en Qdrant y traduce glosas a español con Bedrock.

## Requisitos

### Requisito 1: Reconocer una seña
**Historia:** Como persona sorda, quiero que el sistema reconozca mi seña para que el oyente entienda lo que digo.

#### Criterios de aceptación
1. CUANDO el frontend envíe una secuencia de puntos clave a `POST /reconocer` EL SISTEMA DEBERÁ responder con las 3 glosas más cercanas y su confianza en menos de 300 ms.
2. CUANDO la distancia coseno al prototipo más cercano supere el umbral configurado (0,35 por defecto) EL SISTEMA DEBERÁ responder con el estado "desconocida".
3. EL SISTEMA DEBERÁ buscar solo entre prototipos con `estado = validada` en la colección `senas_lsc`.
4. SI la secuencia tiene menos de 8 cuadros con manos ENTONCES EL SISTEMA DEBERÁ responder un error 422 con mensaje en español.

### Requisito 2: Glosas a frase
**Historia:** Como oyente, quiero leer una frase natural en español y no una lista de glosas.

#### Criterios de aceptación
1. CUANDO se reciba una lista de glosas en `POST /frase` EL SISTEMA DEBERÁ devolver una frase en español generada con Bedrock.
2. SI Bedrock no responde en 3 segundos o falla ENTONCES EL SISTEMA DEBERÁ devolver las glosas unidas en minúscula y marcar `origen = respaldo`.
3. CUANDO se repita la misma lista de glosas EL SISTEMA DEBERÁ responder desde caché.

### Requisito 3: Voz
#### Criterios de aceptación
1. CUANDO se reciba un texto en `POST /voz` EL SISTEMA DEBERÁ devolver audio en español de Colombia generado con Polly.
2. SI Polly falla ENTONCES EL SISTEMA DEBERÁ responder 503 para que el frontend use la voz del navegador.

### Requisito 4: Enseñar una seña nueva
**Historia:** Como persona sorda, quiero enseñarle una seña al sistema con cinco grabaciones.

#### Criterios de aceptación
1. CUANDO se reciban 5 grabaciones de una glosa en `POST /senas` EL SISTEMA DEBERÁ guardar un punto por grabación y un prototipo en `senas_lsc` con estado "validada" (la validación comunitaria es trabajo futuro).
2. EL SISTEMA DEBERÁ conservar los puntos clave crudos de cada grabación y guardar `version_codificador` en cada vector.
3. SI llegan menos de 5 grabaciones ENTONCES EL SISTEMA DEBERÁ rechazar la petición con un mensaje en español.
4. CUANDO se pida `GET /senas` EL SISTEMA DEBERÁ listar las señas con su estado y número de validaciones.

### Requisito 5: Validación comunitaria (trabajo futuro)
_Fuera del MVP. El endpoint y su lógica se conservan, pero `POST /senas` guarda las señas ya validadas y el
frontend no ofrece «Validar»._
#### Criterios de aceptación
1. CUANDO una seña pendiente reciba 2 validaciones de personas distintas a su autor en `POST /senas/{id}/validar` EL SISTEMA DEBERÁ cambiar su estado a "validada".
2. SI el autor intenta validar su propia seña ENTONCES EL SISTEMA DEBERÁ rechazarlo.

### Requisito 6: Practicar
**Historia:** Como oyente, quiero saber qué tan bien hice una seña y qué corregir.

#### Criterios de aceptación
1. CUANDO un oyente envíe su intento de una glosa en `POST /practicar` EL SISTEMA DEBERÁ devolver un puntaje de 0 a 100.
2. EL SISTEMA DEBERÁ indicar la parte con mayor diferencia: forma de la mano, movimiento o posición.

### Requisito 7: Deletrear
**Historia:** Como persona sorda, quiero deletrear mi nombre para presentarme.

#### Criterios de aceptación
1. CUANDO se reciba una secuencia de puntos de la mano en `POST /deletrear` EL SISTEMA DEBERÁ devolver las letras estáticas segmentadas por estabilidad.
2. EL SISTEMA DEBERÁ devolver una palabra sugerida a partir de las letras.

### Requisito 8: Servicios compartidos con el playground
#### Criterios de aceptación
1. EL SISTEMA DEBERÁ exponer en `backend/lsc/encoder.py` una función `embed` que reciba una secuencia y devuelva 128 números con norma 1.
2. EL SISTEMA DEBERÁ exponer en `backend/core/qdrant.py` funciones para crear colecciones, guardar puntos y buscar vecinos con filtros.
3. MIENTRAS el codificador entrenado no esté disponible EL SISTEMA DEBERÁ usar el plan B (promedio de puntos normalizados) con la misma firma.

### Requisito 9: Evaluación del modelo
#### Criterios de aceptación
1. CUANDO se ejecute `ml/evaluate.py` EL SISTEMA DEBERÁ reportar la precisión con 5 ejemplos sobre 15 señas no vistas, con el codificador y con puntos crudos.

### Requisito 10: Datos de demo
#### Criterios de aceptación
1. CUANDO se ejecute la carga de demo EL SISTEMA DEBERÁ registrar las 20 señas de cita médica como validadas.
