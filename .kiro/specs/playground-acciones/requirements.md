# Requirements Document

Spec: playground-acciones.

Dueño: Persona 3 (Backend Gestos). Carpeta: `backend/playground/`.
Usa de lsc-core: `backend/lsc/encoder.py` (`embed`) y `backend/core/qdrant.py`. No toca `senas_lsc`.

## Introduction
Gestos personales asociados a un texto o a una acción. Reutiliza el mismo codificador de señas,
pero guarda los vectores en una colección privada y ejecuta solo acciones de una lista blanca.

## Glossary
- **EL SISTEMA**: el backend del playground (`backend/playground/`).
- **Gesto personal**: gesto propio de un usuario, privado, guardado en `gestos_personales`; no es una seña de LSC.
- **Acción**: lo que hace un gesto; solo los tipos de la lista blanca: texto, url, webhook y pipeline.
- **Pipeline**: acción de 1 a 5 pasos de tipo texto, url o webhook, ejecutados en orden.
- **Confianza**: similitud coseno entre la secuencia y el gesto más cercano (1 = idéntico).
- **`usuario_id`**: valor del encabezado `X-Usuario-Id`.

## Requirements

### Requisito 1: Registrar un gesto personal
**Historia:** Como usuario, quiero grabar un gesto propio cinco veces para usarlo como atajo.

#### Criterios de aceptación
1. CUANDO el usuario envíe 5 grabaciones de un gesto en `POST /gestos` EL SISTEMA DEBERÁ guardarlas en la colección `gestos_personales` con su `usuario_id`.
2. EL SISTEMA NUNCA DEBERÁ escribir un gesto personal en la colección `senas_lsc`.
3. SI el nombre del gesto ya existe para ese usuario ENTONCES EL SISTEMA DEBERÁ rechazarlo con un mensaje en español.
4. CUANDO se pida `GET /gestos` EL SISTEMA DEBERÁ devolver solo los gestos de ese `usuario_id`, cada uno con su acción asociada o `null`.

### Requisito 2: Reconocer un gesto personal
#### Criterios de aceptación
1. CUANDO se envíe una secuencia a `POST /gestos/reconocer` EL SISTEMA DEBERÁ buscar solo entre los gestos del mismo `usuario_id`.
2. CUANDO la confianza sea igual o mayor a 0,85 EL SISTEMA DEBERÁ devolver el gesto y su acción asociada.
3. SI la confianza es menor a 0,85 ENTONCES EL SISTEMA DEBERÁ responder "sin_coincidencia" y no ejecutar nada.

### Requisito 3: Asociar una acción
**Historia:** Como usuario, quiero que mi gesto escriba un texto, abra una página o avise a alguien.

#### Criterios de aceptación
1. CUANDO el usuario asocie una acción en `PUT /gestos/{id}/accion` EL SISTEMA DEBERÁ aceptar solo los tipos texto, url, webhook y pipeline.
2. SI una URL no usa `https://` o apunta a `localhost` o a una IP privada ENTONCES EL SISTEMA DEBERÁ rechazarla.
3. SI un pipeline contiene otro pipeline o más de 5 pasos ENTONCES EL SISTEMA DEBERÁ rechazarlo.

### Requisito 4: Ejecutar una acción
#### Criterios de aceptación
1. CUANDO se ejecute una acción de tipo texto EL SISTEMA DEBERÁ devolver el texto y el modo de presentación (pantalla grande o voz).
2. CUANDO se ejecute una acción de tipo url EL SISTEMA DEBERÁ devolver la URL para que el frontend la abra.
3. CUANDO se ejecute un webhook EL SISTEMA DEBERÁ hacer la petición HTTP con un tiempo máximo de 5 segundos.
4. CUANDO un pipeline supere 10 segundos EL SISTEMA DEBERÁ cancelarlo y registrarlo como fallido.
5. EL SISTEMA DEBERÁ sustituir en los cuerpos solo variables conocidas como `{{usuario.nombre}}`, sin evaluar expresiones.

### Requisito 5: Confirmación
#### Criterios de aceptación
1. CUANDO una acción webhook o pipeline se ejecute por primera vez EL SISTEMA DEBERÁ responder `requiere_confirmacion` sin ejecutarla.
2. CUANDO llegue la misma petición con `confirmado = true` EL SISTEMA DEBERÁ ejecutarla.

### Requisito 6: Historial
#### Criterios de aceptación
1. CUANDO se ejecute, falle o se cancele cualquier acción EL SISTEMA DEBERÁ registrarla con fecha, gesto, tipo y resultado.
2. CUANDO se pida `GET /acciones/historial` EL SISTEMA DEBERÁ devolver las ejecuciones del usuario, de la más reciente a la más antigua.

### Requisito 7: Pipeline de demo "AYUDA"
#### Criterios de aceptación
1. CUANDO se ejecute la carga de demo EL SISTEMA DEBERÁ crear el pipeline "AYUDA": texto en pantalla grande "Necesito ayuda, soy sorda" y un webhook a la URL de `WEBHOOK_DEMO_URL`.
