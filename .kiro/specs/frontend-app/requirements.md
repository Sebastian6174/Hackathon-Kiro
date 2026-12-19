# Requisitos: frontend-app

Dueño: Persona 1 (Frontend). Carpeta: `frontend/`.
Depende de: `contracts/openapi.yaml`. Trabaja con mocks hasta que el backend esté listo.

## Introducción
Interfaz web de Señas Vivas. Captura la cámara, extrae puntos clave con MediaPipe en el navegador,
segmenta cada seña y la envía al backend. Muestra los seis módulos: Inicio, Conversar, Enseñar,
Practicar, Deletreo y Playground. Nunca envía imágenes ni video.

## Requisitos

### Requisito 1: Cámara y puntos clave
**Historia:** Como persona sorda, quiero ver que la cámara detecta mis manos para saber que el sistema me está viendo.

#### Criterios de aceptación
1. CUANDO el usuario conceda acceso a la cámara EL SISTEMA DEBERÁ mostrar el video con los puntos clave superpuestos en tiempo real.
2. CUANDO el usuario niegue el acceso a la cámara EL SISTEMA DEBERÁ mostrar un mensaje en español que explique cómo activarla.
3. MIENTRAS no se detecten manos EL SISTEMA DEBERÁ mostrar un indicador visual "No veo tus manos".
4. EL SISTEMA DEBERÁ cargar los modelos y el WASM de MediaPipe desde archivos locales, sin depender de internet.

### Requisito 2: Captura y segmentación de una seña
**Historia:** Como persona sorda, quiero que el sistema sepa cuándo empieza y termina cada seña.

#### Criterios de aceptación
1. CUANDO el usuario pulse "Grabar" EL SISTEMA DEBERÁ acumular cuadros hasta que pulse "Listo".
2. CUANDO el modo automático esté activo y no se detecten manos durante 600 ms después de una seña EL SISTEMA DEBERÁ cerrar el segmento y enviarlo.
3. SI un segmento tiene menos de 8 cuadros con manos ENTONCES EL SISTEMA DEBERÁ descartarlo sin enviarlo.
4. EL SISTEMA DEBERÁ enviar solo puntos clave con el formato del contrato, nunca imágenes.

### Requisito 3: Conversar
**Historia:** Como persona sorda, quiero que mis señas se conviertan en una frase en español que el oyente lea y escuche.

#### Criterios de aceptación
1. CUANDO se reconozca una seña EL SISTEMA DEBERÁ mostrar su glosa y su confianza en menos de un segundo.
2. CUANDO el backend responda "desconocida" EL SISTEMA DEBERÁ mostrar "No conozco esta seña" y el botón "Enseñármela".
3. CUANDO el usuario pulse "Formar frase" EL SISTEMA DEBERÁ mostrar la frase en español y leerla en voz alta.
4. EL SISTEMA DEBERÁ mostrar siempre en pantalla el texto que se lee en voz alta.
5. CUANDO el oyente escriba una respuesta EL SISTEMA DEBERÁ mostrarla en letra grande.

### Requisito 4: Enseñar y validar
**Historia:** Como persona sorda, quiero enseñarle una seña nueva al sistema grabándola cinco veces.

#### Criterios de aceptación
1. MIENTRAS el usuario esté en Enseñar EL SISTEMA DEBERÁ mostrar el progreso de 1 a 5 grabaciones.
2. CUANDO se completen 5 grabaciones EL SISTEMA DEBERÁ enviarlas y mostrar la seña como "pendiente de validación".
3. CUANDO el usuario abra "Por validar" EL SISTEMA DEBERÁ listar las señas pendientes de otras personas con un botón "Validar".

### Requisito 5: Practicar
**Historia:** Como oyente, quiero imitar una seña y saber qué tan bien la hice.

#### Criterios de aceptación
1. CUANDO el oyente elija una seña EL SISTEMA DEBERÁ mostrar su video de referencia junto a la cámara.
2. CUANDO el backend devuelva el resultado EL SISTEMA DEBERÁ mostrar el puntaje de 0 a 100 y un consejo sobre la parte que más difiere (forma de la mano, movimiento o posición).

### Requisito 6: Deletreo
**Historia:** Como persona sorda, quiero deletrear mi nombre para presentarme.

#### Criterios de aceptación
1. MIENTRAS el usuario deletree EL SISTEMA DEBERÁ mostrar las letras reconocidas a medida que llegan.
2. CUANDO el backend sugiera una palabra EL SISTEMA DEBERÁ preguntar "¿Te llamas {nombre}?" y aceptar SÍ o NO.
3. CUANDO el usuario confirme EL SISTEMA DEBERÁ mostrar y leer "Hola, me llamo {nombre}".

### Requisito 7: Playground
**Historia:** Como usuario, quiero crear un gesto propio y asociarle un texto o una acción.

#### Criterios de aceptación
1. CUANDO el usuario grabe 5 veces un gesto nuevo EL SISTEMA DEBERÁ enviarlo a `/gestos` y mostrarlo en "Mis gestos".
2. CUANDO el usuario asocie una acción EL SISTEMA DEBERÁ ofrecer solo los tipos texto, url, webhook y pipeline.
3. CUANDO el backend indique que una acción requiere confirmación EL SISTEMA DEBERÁ mostrar un aviso de 2 segundos con botón "Cancelar".
4. CUANDO una acción de tipo url se ejecute EL SISTEMA DEBERÁ abrir la página en una pestaña nueva.
5. EL SISTEMA DEBERÁ mostrar el historial de ejecuciones del usuario.
6. EL SISTEMA DEBERÁ indicar visualmente que los gestos del playground no son señas de LSC.

### Requisito 8: Modo demo
**Historia:** Como equipo, queremos que la demo no se detenga si el backend falla.

#### Criterios de aceptación
1. SI el backend no responde en 3 segundos ENTONCES EL SISTEMA DEBERÁ usar los mocks y mostrar el aviso "Modo demo".
2. CUANDO la variable `VITE_MODO_DEMO` esté activa EL SISTEMA DEBERÁ usar solo mocks.

### Requisito 9: Accesibilidad
**Historia:** Como persona sorda, quiero que nada importante llegue solo por sonido.

#### Criterios de aceptación
1. EL SISTEMA DEBERÁ acompañar todo audio con texto visible.
2. EL SISTEMA DEBERÁ tener contraste AA en textos y botones, y botones operables con teclado.
3. EL SISTEMA DEBERÁ mostrar el estado de la cámara y de la grabación con color e ícono, no solo con color.
