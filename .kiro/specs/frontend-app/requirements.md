# Requirements Document

Spec: frontend-app. Spec: frontend-app. Dueño: Persona 1 (Frontend). Carpeta: `frontend/`.
Fuente de diseño: Figma «Señas Vivas — Pantallas de escritorio» (7 pantallas + menú lateral).
Depende de: `contracts/openapi.yaml`. Trabaja con datos de ejemplo hasta que el backend esté listo.

## Introduction
Interfaz de escritorio de Señas Vivas. Usa la cámara real del dispositivo, muestra las pantallas del diseño
(Traducir, Registrar seña, Biblioteca, Atajos con gestos, Editor de flujo, Nuevo atajo y Editor visual de flujo)
y anima las interacciones. El video se muestra solo en pantalla: nunca se guarda ni se envía.

> Cambio frente a la versión anterior de esta spec: el diseño de Figma reemplaza las pantallas Inicio, Conversar,
> Enseñar, Practicar, Deletreo y Playground. Practicar y Deletreo quedan fuera del MVP de interfaz.
> El diseño incluye acciones del sistema (abrir aplicaciones, comandos). `product.md` las deja fuera de alcance;
> el equipo debe decidir si se mantienen antes de conectar el backend. Hoy el frontend solo las simula.

## Glossary
- **Glosa**: palabra en mayúsculas que representa una seña de LSC.
- **Atajo**: gesto personal asociado a una acción o a un flujo. No es una seña de LSC.
- **Flujo**: varios pasos que se ejecutan con un solo gesto.
- **Nodo**: un paso del flujo dibujado en el lienzo del editor visual.

## Requirements

### Requirement 1: Cámara del dispositivo
**User Story:** Como persona que usa la app, quiero ver mi cámara y poder elegir cuál usar.

#### Acceptance Criteria
1. CUANDO se abra Traducir o Registrar seña EL SISTEMA DEBERÁ pedir permiso y mostrar el video de la cámara del dispositivo.
2. CUANDO haya más de una cámara EL SISTEMA DEBERÁ ofrecer un menú para elegirla y recordar la elección.
3. CUANDO el usuario niegue el permiso, no haya cámara o esté ocupada EL SISTEMA DEBERÁ mostrar un mensaje en español y un botón «Reintentar».
4. CUANDO el usuario salga de las pantallas con cámara EL SISTEMA DEBERÁ apagar la cámara.
5. MIENTRAS la cámara esté apagada EL SISTEMA DEBERÁ mostrar el esqueleto de ejemplo con el rótulo «Vista de ejemplo».
6. EL SISTEMA NUNCA DEBERÁ guardar ni enviar imágenes o video.
7. EL SISTEMA DEBERÁ mostrar en el menú lateral el nombre y el estado de la cámara.

### Requirement 2: Traducir
**User Story:** Como persona sorda, quiero que mis señas se conviertan en una frase en español que el oyente lea y escuche.

#### Acceptance Criteria
1. CUANDO el usuario pulse el botón de captura EL SISTEMA DEBERÁ alternar entre capturar y detener, y mostrar las glosas a medida que aparecen.
2. CUANDO termine una captura EL SISTEMA DEBERÁ mostrar la frase en español y agregarla al historial «Antes».
3. CUANDO el usuario pulse «Leer en voz alta» EL SISTEMA DEBERÁ leer la frase y mantenerla visible en pantalla.
4. CUANDO el usuario pulse «Copiar» EL SISTEMA DEBERÁ copiar la frase y avisarlo.
5. CUANDO el usuario pulse «Corregir» EL SISTEMA DEBERÁ permitir editar la frase y guardar con Enter.
6. EL SISTEMA DEBERÁ mostrar las 3 señas más parecidas con su similitud y el umbral de «No conozco esta seña».

### Requirement 3: Registrar seña
**User Story:** Como persona sorda, quiero enseñarle una seña nueva a la app grabándola cinco veces.

#### Acceptance Criteria
1. CUANDO el usuario pulse grabar EL SISTEMA DEBERÁ registrar una muestra y avanzar el progreso de 5 muestras.
2. MIENTRAS falten muestras o la glosa esté vacía EL SISTEMA DEBERÁ mantener deshabilitado «Guardar seña».
3. CUANDO el usuario guarde EL SISTEMA DEBERÁ agregar la seña a la Biblioteca, lista para reconocerse (la validación comunitaria es trabajo futuro).
4. CUANDO el usuario elija «Gesto de atajo» EL SISTEMA DEBERÁ indicar que ese gesto no forma parte de la LSC.

### Requirement 4: Biblioteca
**User Story:** Como persona que usa la app, quiero encontrar rápido las señas y los gestos que tengo guardados.

#### Acceptance Criteria
1. EL SISTEMA DEBERÁ mostrar el número de señas.
2. CUANDO el usuario cambie de pestaña o escriba en la búsqueda EL SISTEMA DEBERÁ filtrar los mosaicos sin tildes ni mayúsculas.
3. CUANDO el usuario pulse un mosaico EL SISTEMA DEBERÁ resaltarlo.
4. ~~CUANDO un mosaico esté pendiente EL SISTEMA DEBERÁ ofrecer «Validar».~~ Trabajo futuro (validación comunitaria).

### Requirement 5: Atajos con gestos
**User Story:** Como usuario, quiero asociar un gesto mío a una acción y poder activarlo o pausarlo.

#### Acceptance Criteria
1. EL SISTEMA DEBERÁ listar los atajos con su acción, sus usos y un interruptor de activación.
2. CUANDO el usuario pulse «+ Nuevo atajo» EL SISTEMA DEBERÁ ofrecer «Acción simple» y «Flujo».
3. CUANDO el usuario abra un atajo de tipo flujo EL SISTEMA DEBERÁ mostrar el Editor de flujo.
4. EL SISTEMA DEBERÁ permitir pausar el modo escucha y ajustar la seguridad (confirmar, sostener 1 s, confianza mínima).

### Requirement 6: Editor de flujo y Editor visual
**User Story:** Como usuario, quiero armar un flujo de varios pasos con un solo gesto y probarlo antes de usarlo.

#### Acceptance Criteria
1. CUANDO el usuario agregue una acción desde el catálogo EL SISTEMA DEBERÁ añadir el paso con animación y permitir quitarlo.
2. CUANDO el usuario pulse «Probar flujo» EL SISTEMA DEBERÁ simular la ejecución paso a paso sin ejecutar nada en el equipo.
3. CUANDO el usuario arrastre un nodo en el lienzo EL SISTEMA DEBERÁ mover el nodo y sus conexiones.
4. CUANDO el usuario suelte un nodo de la paleta sobre el lienzo EL SISTEMA DEBERÁ crearlo en esa posición.
5. CUANDO el usuario seleccione un nodo EL SISTEMA DEBERÁ mostrar sus opciones en el inspector y permitir eliminarlo, salvo el disparador.

### Requirement 7: Nuevo atajo
**User Story:** Como usuario, quiero configurar qué hace un gesto y ver un resumen antes de guardarlo.

#### Acceptance Criteria
1. CUANDO el usuario elija un tipo de acción EL SISTEMA DEBERÁ mostrar sus opciones sin perder lo ya escrito.
2. CUANDO el usuario cambie cualquier opción EL SISTEMA DEBERÁ actualizar la vista previa y sus pasos.
3. CUANDO el usuario guarde EL SISTEMA DEBERÁ agregar el atajo a la lista y avisarlo.

### Requirement 8: Interacción y animación
**User Story:** Como usuario, quiero que la interfaz responda con movimiento suave a lo que hago.

#### Acceptance Criteria
1. EL SISTEMA DEBERÁ animar la transición entre pantallas y los estados hover, foco y presionado de botones y mosaicos.
2. CUANDO el sistema operativo pida menos movimiento EL SISTEMA DEBERÁ reducir las animaciones.

### Requirement 9: Accesibilidad
**User Story:** Como persona sorda, quiero que nada importante llegue solo por sonido.

#### Acceptance Criteria
1. EL SISTEMA DEBERÁ acompañar todo audio con el mismo texto en pantalla.
2. EL SISTEMA DEBERÁ permitir operar todos los botones con teclado y mostrar el foco.
3. EL SISTEMA DEBERÁ indicar el estado de la cámara y de la grabación con texto o ícono, no solo con color.



