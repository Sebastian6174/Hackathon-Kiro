# Diseño: frontend-app

> TODO (2:00–2:30): pedir a Kiro que complete este diseño a partir de `requirements.md` y revisarlo antes de generar `tasks.md`.

## Resumen
App React + Vite + TypeScript. MediaPipe `HolisticLandmarker` corre en el navegador; solo viajan puntos clave al backend.

## Arquitectura
```
Cámara ──► camera/holistic.ts ──► camera/segmenter.ts ──► api/client.ts ──► backend (HTTP)
                 │                                             │
                 ▼                                             ▼
      components/LandmarkOverlay                       api/mocks.ts (modo demo)
                                                               │
                         pages/*  ◄────────────────────────────┘
                           │
                           ▼
                    speech/speak.ts (voz + subtítulos)
```

## Componentes
| Módulo | Responsabilidad |
| --- | --- |
| `camera/useCamera.ts` | Abrir y cerrar la cámara, permisos |
| `camera/holistic.ts` | Cargar MediaPipe local y devolver puntos por cuadro |
| `camera/segmenter.ts` | Cortar segmentos por botón o pausa de 600 ms |
| `camera/useSignCapture.ts` | Hook que une cámara, holistic y segmentador |
| `api/types.ts` | Tipos espejo del contrato |
| `api/client.ts` | Llamadas HTTP con tiempo máximo y caída a mocks |
| `api/mocks.ts` | Respuestas de ejemplo válidas según el contrato |
| `speech/speak.ts` | Polly vía backend; respaldo `speechSynthesis` |
| `pages/*` | Una página por módulo |
| `components/*` | Piezas reutilizables |

# Design Document — Frontend de Señas Vivas (escritorio)

## Overview

Señas Vivas es una app de escritorio con dos funciones que comparten el mismo motor de reconocimiento:

1. **Traductor de Lengua de Señas Colombiana (LSC) → español.** La cámara captura puntos clave del cuerpo y las manos. Cada seña se convierte en un embedding y se compara con una base vectorial de prototipos para obtener una glosa (`YO`, `DOLOR`, `CABEZA`). Un LLM convierte la secuencia de glosas en una frase natural ("Me duele la cabeza.") y la lee en voz alta.
2. **Atajos con gestos.** La persona registra gestos propios y asocia cada uno a una acción del escritorio (abrir una app, abrir un enlace, una tecla) o a un flujo de varios pasos.

Este documento define solo el **frontend**: pantallas, componentes, sistema visual, estado, contratos con el backend y con el proceso nativo, manejo de errores y pruebas. El backend (API, base vectorial, LLM) tiene su propio diseño.

### Objetivos de diseño

- **Claro antes que decorado.** Fondo oscuro, tipografía grande y un solo color de acento. Sin puntos de estado de colores, sin etiquetas de colores y con pocos recuadros: las secciones se separan con espacio y líneas finas.
- **La cámara es protagonista.** En Traducir y Registrar ocupa la mayor parte de la pantalla.
- **Una acción principal por pantalla**, marcada con el botón redondo de acento o el botón de píldora en acento.
- **Accesible:** todo se puede usar con teclado, el contraste de texto es de al menos 4.5:1 y los objetivos táctiles miden al menos 44 px.

### Fuera de alcance (hackathon)

- Versión móvil (el diseño es fluido, pero solo se prueba en escritorio).
- Señas continuas sin pausas, avatar que seña y traducción de español a LSC.
- Tema claro.

## Architecture

```
┌──────────────────────────── Electron ─────────────────────────────┐
│  Proceso principal (Node)                                         │
│   • Ejecutor de acciones: abrir apps, URLs, teclas, comandos     │
│   • Atajo global Ctrl+Shift+G (pausar/reanudar escucha)           │
│   • Icono en la bandeja del sistema                               │
│            ▲  IPC tipado (preload + contextBridge)                │
│            ▼                                                      │
│  Renderer (React + TypeScript + Vite)                             │
│   • UI: 5 pantallas + menú lateral                                │
│   • Captura: MediaPipe Holistic Landmarker (WASM, en el cliente)  │
│   • Segmentación de señas por pausa                               │
│   • Cliente HTTP → backend FastAPI                                │
│   • TTS: Web Speech API (respaldo: audio desde el backend)        │
└───────────────────────────────┬───────────────────────────────────┘
                                │ HTTPS/JSON
                 ┌──────────────▼──────────────┐
                 │ Backend FastAPI             │
                 │  • /signs (base vectorial)  │
                 │  • /recognize (k-NN)        │
                 │  • /translate (LLM Bedrock) │
                 └─────────────────────────────┘
```

### Decisiones

| Decisión | Elección | Motivo |
|---|---|---|
| Contenedor de escritorio | Electron | Necesita abrir apps y ejecutar acciones del sistema operativo, algo que el navegador no permite. |
| UI | React 18 + TypeScript + Vite | Es el stack que el equipo ya domina y el que fija el steering. |
| Estilos | CSS Modules + variables CSS (tokens) | Sin dependencias pesadas; los tokens quedan en un solo archivo. |
| Estado | Zustand | Estado global simple (captura, sesión de traducción, atajos) sin la complejidad de Redux. |
| Puntos clave | `@mediapipe/tasks-vision` (HolisticLandmarker) | Corre en el cliente, solo envía coordenadas y nunca video. |
| Enrutamiento | React Router (hash router) | Funciona con `file://` dentro de Electron. |

### Flujo de datos: traducción

1. `CameraFeed` entrega cuadros a `useLandmarks` (~30 fps).
2. `useSignSegmenter` acumula los puntos y cierra la seña cuando las manos quedan quietas o salen de cuadro durante ≥ 400 ms.
3. El renderer normaliza la secuencia (centrada en los hombros, escalada por su distancia) y la envía a `POST /recognize`.
4. La respuesta trae los `k` vecinos más cercanos. Si el mejor está por encima del umbral, la glosa se agrega a la sesión; si no, se muestra «No conozco esta seña».
5. Tras una pausa larga (≥ 1,5 s) o al pulsar el botón, la sesión envía las glosas a `POST /translate` y recibe la frase.
6. Si la voz está activada, la frase se lee en voz alta y pasa al historial.

### Flujo de datos: atajos

1. Con el modo escucha activo, el mismo segmentador alimenta `POST /recognize` con `scope=shortcut`.
2. Si la confianza supera el mínimo configurado (por defecto 0,85) y el gesto se sostuvo 1 s, el renderer pide al proceso principal `actions:run` con el id del atajo.
3. Si el atajo es un flujo y "Confirmar antes de un flujo" está activo, primero aparece un diálogo de confirmación.
4. El proceso principal ejecuta los pasos en orden y emite `actions:progress` por cada uno.

## Visual System

### Tokens de color

| Token | Valor | Uso |
|---|---|---|
| `--bg` | `#0E0E11` | Fondo de la app |
| `--rail` | `#09090B` | Menú lateral |
| `--surface` | `#18181C` | Controles segmentados y campos con relleno |
| `--surface-2` | `#1C1C21` | Mosaicos, ítem activo del menú, iconos de fila |
| `--line` | `#26262C` | Divisores y pistas de barras |
| `--line-soft` | `#1F1F24` | Divisores entre filas de lista |
| `--text` | `#F4F4F5` | Texto principal |
| `--text-2` | `#A1A1AA` | Texto secundario |
| `--text-3` | `#8A8A93` | Rótulos en mayúsculas y metadatos |
| `--disabled` | `#71717A` | Elementos apagados |
| `--accent` | `#D4FF3A` | **Único acento**: acción principal, selección y progreso |
| `--on-accent` | `#0E0E11` | Texto e iconos sobre el acento |

Reglas:
- El acento marca solo una cosa a la vez por zona: la acción principal, el elemento seleccionado o el progreso.
- Los estados (validada, pendiente, apagado) se expresan con **texto y luminosidad**, nunca con colores nuevos ni etiquetas de color.
- Los errores se dicen en texto, en `--text`, con un icono de alerta de trazo. No se agrega rojo.

### Tipografía

| Rol | Fuente | Tamaño / peso | Estilo |
|---|---|---|---|
| Título de pantalla (`h1`) | Archivo | 44 px / 900 | MAYÚSCULAS, tracking −0.02em, interlineado 1 |
| Traducción principal | Archivo | 46 px / 800 | Frase normal |
| Glosas | Archivo | 26 px / 800 | MAYÚSCULAS, separadas por « / » |
| Nombre en mosaico o fila | Archivo | 18–22 px / 800 | MAYÚSCULAS |
| Rótulo de sección | Inter | 12 px / 600 | MAYÚSCULAS, tracking 0.14em, `--text-3` |
| Cuerpo | Inter | 14–16 px / 400–600 | — |
| Código y detalle técnico | `ui-monospace` | 13 px | Detalles de pasos y atajos de teclado |

### Espaciado, formas y movimiento

- Escala de espaciado: 4 · 8 · 12 · 16 · 20 · 24 · 28 · 32 · 40 · 48 px.
- Contenido principal: padding de 32 px vertical y 40 px horizontal; separación entre columnas de 40–48 px.
- Radios: cámara 18 px, mosaicos 16 px, iconos 14 px, menú 8 px, botones y toggles en píldora (999 px).
- Divisores de 1 px en lugar de tarjetas con borde.
- Transiciones de 120–180 ms en hover y selección. Con `prefers-reduced-motion` se desactivan la cuenta regresiva animada y las barras animadas, y solo cambia el valor.

### Componentes base

| Componente | Variantes | Notas |
|---|---|---|
| `Button` | `primary` (acento), `light` (blanco), `ghost` (solo texto), `outline` | Píldora de 48 px de alto |
| `RecordButton` | `idle` (círculo interior), `recording` (cuadrado interior) | Círculo de 72 px en acento; `aria-label` cambia con el estado |
| `Toggle` | on / off | 48×28; on = pista en acento con perilla oscura |
| `Segmented` | 2–3 opciones | Píldora `--surface`; la opción activa es blanca |
| `TextField` / `Select` | `display` (Archivo 30 px) y `body` | Sin caja, solo línea inferior `--line` |
| `Tabs` | — | Texto con subrayado de 2 px en acento |
| `ProgressSegments` | n segmentos | Hecho = acento, siguiente = `--disabled`, pendiente = `--line` |
| `MeterBar` | — | Línea de 2 px; el valor va en acento o en gris si no es el principal |
| `SectionLabel` | — | Rótulo de 12 px en mayúsculas con `border-top` opcional |
| `Tile` | `default`, `featured` (acento), `muted` (pendiente) | Proporción 1:0.82 y padding de 20 px |

## Components and Interfaces

### Estructura de carpetas

```
src/renderer/
  app/            App.tsx, router.tsx, tokens.css
  components/     Button, RecordButton, Toggle, Segmented, Tabs,
                  TextField, ProgressSegments, MeterBar, Tile, Sidebar
  features/
    capture/      CameraFeed.tsx, SkeletonOverlay.tsx, useLandmarks.ts,
                  useSignSegmenter.ts, normalize.ts
    translate/    TranslatePage.tsx, GlossLine.tsx, TranslationPanel.tsx,
                  NeighborsList.tsx, HistoryList.tsx, useTranslateSession.ts
    register/     RegisterPage.tsx, Countdown.tsx, SampleRecorder.ts
    library/      LibraryPage.tsx, SignGrid.tsx
    shortcuts/    ShortcutsPage.tsx, ShortcutRow.tsx, ListenModePanel.tsx
    flows/        FlowEditorPage.tsx, StepList.tsx, ActionPalette.tsx
  services/       api.ts (backend), native.ts (IPC), tts.ts
  store/          captureStore.ts, sessionStore.ts, shortcutsStore.ts
src/main/         main.ts, preload.ts, actionRunner.ts, globalShortcut.ts
```

### Layout general (`AppShell`)

- Fila flexible: `Sidebar` (232 px, `--rail`) y contenido (`flex: 999 1 560px`).
- Si la ventana mide menos de 800 px de ancho, el menú pasa arriba en una fila horizontal.
- Tamaño mínimo de ventana en Electron: 1024 × 720. Tamaño inicial: 1280 × 820.

### `Sidebar`

- Logo y nombre "SEÑAS VIVAS".
- Grupo **Traducción**: Traducir, Registrar seña, Biblioteca.
- Grupo **Automatización**: Atajos con gestos, Flujos.
- Al pie: nombre de la cámara y estado en texto ("30 fps · lista" / "sin acceso"), y el enlace a Ajustes.
- Ítem activo: fondo `--surface-2` y texto en acento.

### Pantalla 1 · Traducir (`/`)

| Zona | Contenido |
|---|---|
| Encabezado | Rótulo «LSC → Español», título TRADUCIR y, a la derecha, voz de salida y modo de fin de seña como texto |
| Columna izquierda (3/5) | `CameraFeed` 16:10 con `SkeletonOverlay` en acento, rótulo «En vivo · 2 manos» y una línea de progreso de la seña en curso. Debajo, `RecordButton` y `GlossLine` |
| Columna derecha (2/5) | `TranslationPanel` (frase en 46 px + Leer en voz alta / Copiar / Corregir), `NeighborsList` (top 3 con `MeterBar` y puntaje) con la nota del umbral 0,75, y `HistoryList` |

Estados:
- **Sin cámara:** el área de cámara muestra el texto «No hay acceso a la cámara» y un botón «Dar permiso».
- **Seña desconocida:** en `GlossLine` aparece «No conozco esta seña» en `--text-3` en lugar de una glosa.
- **Traduciendo:** la frase anterior se queda en `--text-3` y el botón «Leer en voz alta» se deshabilita hasta que llega la nueva.

Acciones:
- `RecordButton`: iniciar o pausar la captura. Teclado: `Espacio`.
- «Corregir»: abre un campo para editar la frase. La corrección se guarda en el historial y se envía como retroalimentación.

### Pantalla 2 · Registrar seña (`/register`)

| Zona | Contenido |
|---|---|
| Encabezado | «Paso 2 de 3 · Grabar» y REGISTRAR SEÑA |
| Izquierda | Cámara con esqueleto atenuado y cuenta regresiva de 120 px en acento (3‑2‑1). Debajo, `RecordButton` y `ProgressSegments` de 5, con «2 de 5 muestras grabadas · consistencia 91 %» |
| Derecha | `Segmented` Palabra / Gesto de atajo, campo Glosa (display), campo Significa, `Select` de categoría, nota de privacidad y validación, y los botones Guardar seña / Cancelar |

Reglas:
- «Guardar seña» se habilita solo con 5 muestras y glosa no vacía.
- Si la consistencia es menor a 70 % o la seña queda a menos de 0,25 de distancia de otra existente, aparece un aviso en texto bajo la barra con el botón «Regrabar muestra n».
- Si se elige «Gesto de atajo», el campo Significa se reemplaza por el selector de acción, y al guardar se navega a `/flows/new?gesture=<id>`.
- Toda seña nueva queda con estado `pending` hasta que otra persona la valida (la validación no es parte de esta pantalla).

### Pantalla 3 · Biblioteca (`/library`)

- Encabezado con un resumen en una línea («20 señas · 14 validadas · 6 pendientes») y el botón «+ Nueva seña».
- `Tabs`: Todas, Validadas, Pendientes, Atajos. A la derecha, búsqueda por glosa o significado.
- `SignGrid` de 4 columnas (3 bajo 1100 px) con `Tile`:
  - Validada: `default`.
  - Pendiente: `muted`, con el texto «Pendiente de validación» en lugar del significado.
  - Atajo: icono de rayo y la acción como subtítulo.
- Al pulsar un mosaico se abre un panel lateral con el video de referencia (si existe), las muestras, las acciones Validar / Regrabar / Eliminar y la fecha de registro.

### Pantalla 4 · Atajos con gestos (`/shortcuts`)

- Encabezado ATAJOS y el botón «+ Nuevo atajo».
- Lista de `ShortcutRow` separadas por `--line-soft`: icono del gesto (en acento si está activo), nombre, acción, número de usos y `Toggle`. Las filas apagadas bajan a `--disabled`.
- Columna derecha (`ListenModePanel`):
  - **Modo escucha:** estado ACTIVO / EN PAUSA en Archivo 30 px y la explicación del atajo global `Ctrl+Shift+G`.
  - **Seguridad:** «Confirmar antes de un flujo», «Sostener el gesto 1 s» y la confianza mínima (0,85).
  - **Último:** el último atajo ejecutado y su resultado.

### Pantalla 5 · Editor de flujo (`/flows/:id`)

- Encabezado con «← Atajos», el nombre del flujo editable y los botones «Probar flujo» (outline) y «Guardar» (acento).
- Bloque disparador en acento: «Cuando hago el gesto», el nombre del gesto y el enlace «Regrabar».
- `StepList`: pasos numerados unidos por una línea vertical. Cada paso muestra tipo (rótulo), título y detalle en monoespaciado. Se reordenan arrastrando o con `Alt+↑/↓` y se eliminan con `Supr`.
- «+ Añadir paso» al final.
- `ActionPalette` a la derecha: Abrir aplicación, Abrir enlace, Atajo de teclado, Escribir texto, Comando de terminal, Esperar, Hablar texto.
- **Prueba:** registro paso a paso con tiempos. Durante la prueba, los números de los pasos completados pasan a acento.

## Data Models

```ts
type SignStatus = 'validated' | 'pending';
type SignKind = 'word' | 'shortcut';

interface Sign {
  id: string;
  gloss: string;            // "DOLOR"
  meanings: string[];       // ["dolor", "doler"]
  category: string;         // "Cita médica"
  kind: SignKind;
  status: SignStatus;
  samples: number;          // 5
  createdAt: string;        // ISO
}

interface Neighbor { signId: string; gloss: string; score: number } // score 0–1

interface RecognizeResponse {
  best: Neighbor | null;    // null si está bajo el umbral
  neighbors: Neighbor[];    // top 3
  threshold: number;        // 0.75
}

interface TranslationEntry {
  id: string;
  glosses: string[];
  text: string;             // "Me duele la cabeza."
  correctedText?: string;
  at: string;
}

type ActionStep =
  | { type: 'openApp'; app: string; args?: string[] }
  | { type: 'openUrl'; url: string }
  | { type: 'keys'; combo: string }          // "Right", "Ctrl+Shift+T"
  | { type: 'typeText'; text: string }
  | { type: 'command'; command: string }
  | { type: 'wait'; ms: number }
  | { type: 'speak'; text: string };

interface Shortcut {
  id: string;
  gestureSignId: string;
  name: string;
  steps: ActionStep[];      // 1 paso = acción simple; >1 = flujo
  enabled: boolean;
  uses: number;
}

interface ListenSettings {
  active: boolean;
  confirmFlows: boolean;    // true
  holdMs: number;           // 1000
  minConfidence: number;    // 0.85
}
```

### Contrato con el backend (consumido por `services/api.ts`)

| Método | Ruta | Cuerpo | Respuesta |
|---|---|---|---|
| GET | `/signs?kind=&status=&q=` | — | `Sign[]` |
| POST | `/signs` | `{ gloss, meanings, category, kind, samples: Landmarks[][] }` | `Sign` |
| POST | `/recognize` | `{ sequence: Landmarks[], scope: 'word' \| 'shortcut' }` | `RecognizeResponse` |
| POST | `/translate` | `{ glosses: string[] }` | `{ text: string }` |
| POST | `/translate/feedback` | `{ entryId, correctedText }` | `204` |

### Contrato IPC con el proceso principal (`services/native.ts`)

| Canal | Dirección | Datos |
|---|---|---|
| `actions:run` | renderer → main | `{ shortcutId, steps: ActionStep[] }` → `{ ok, failedStep? }` |
| `actions:progress` | main → renderer | `{ shortcutId, stepIndex, status: 'done' \| 'error', ms }` |
| `listen:toggle` | main → renderer | `{ active }` (lo emite el atajo global) |
| `shortcuts:sync` | renderer → main | `Shortcut[]` (persistencia local) |

Seguridad del IPC: `contextIsolation: true` y `nodeIntegration: false`. El preload expone solo estas funciones, y `command` se ejecuta únicamente si el usuario lo creó en el editor.

## Error Handling

| Situación | Qué ve la persona | Comportamiento |
|---|---|---|
| Permiso de cámara denegado | «No hay acceso a la cámara» + «Dar permiso» | Las pantallas de captura se deshabilitan; Biblioteca y Atajos siguen funcionando |
| No se detectan manos durante 5 s | Rótulo «Pon las manos frente a la cámara» | La captura sigue y no se envía nada al backend |
| Seña bajo el umbral | «No conozco esta seña» en la línea de glosas | No se agrega glosa y se sugiere «Registrar esta seña» |
| Backend caído o timeout (> 8 s) | «Sin conexión con el servidor. Reintentando…» | Reintento con backoff (1, 2, 4 s); se conservan las glosas ya reconocidas |
| Falla el LLM | Se muestran las glosas unidas como frase de respaldo («yo dolor cabeza») | Se marca la entrada para reintentar |
| Falla un paso del flujo | «Falló el paso 2: no se encontró la app» | Se detiene el flujo; los pasos siguientes no se ejecutan |
| TTS no disponible | El botón «Leer en voz alta» se deshabilita y aparece la nota «Voz no disponible» | Se mantiene el texto en pantalla |

Todos los mensajes van en texto plano en español, sin códigos técnicos. El detalle técnico va a la consola y al log de la app.

## Accessibility

- Navegación completa con teclado: `Tab` en el orden visual, `Espacio` para capturar o grabar y `Esc` para cancelar diálogos.
- Botones reales (`<button>`, `<a href>`); los que solo tienen icono llevan `aria-label`.
- `aria-live="polite"` en la línea de glosas y en la traducción para que los lectores de pantalla anuncien los cambios.
- Contraste comprobado: `--text-3` sobre `--bg` ≈ 5.6:1 y `--on-accent` sobre `--accent` > 15:1.
- Nunca se distingue un estado solo por color: siempre va acompañado de texto.

## Correctness Properties

Propiedades que deben cumplirse para cualquier entrada. Se prueban con *property-based testing* (fast-check).

1. **Normalización invariante:** para cualquier secuencia de puntos, trasladarla o escalarla uniformemente produce la misma secuencia normalizada (con tolerancia de 1e‑6).
2. **Umbral respetado:** para cualquier `RecognizeResponse`, si `best !== null` entonces `best.score >= threshold`; y la UI nunca agrega una glosa cuando `best === null`.
3. **Vecinos ordenados:** `NeighborsList` siempre muestra los puntajes en orden descendente y con 3 elementos como máximo.
4. **Guardar habilitado ⇔ datos completos:** el botón «Guardar seña» está habilitado si y solo si hay 5 muestras y la glosa no está vacía tras recortar espacios.
5. **Filtros consistentes:** en Biblioteca, la unión de los resultados de Validadas, Pendientes y Atajos contiene todos los resultados de Todas.
6. **Flujos en orden:** para cualquier lista de pasos, los eventos `actions:progress` llegan con `stepIndex` estrictamente creciente, y tras un `error` no llega ningún evento más de ese flujo.
7. **Atajos apagados no se ejecutan:** para cualquier atajo con `enabled === false`, un reconocimiento positivo de su gesto nunca dispara `actions:run`.

## Testing Strategy

| Nivel | Herramienta | Qué cubre |
|---|---|---|
| Unitarias | Vitest | `normalize`, `useSignSegmenter` (con secuencias grabadas), stores de Zustand |
| Propiedades | fast-check | Las 7 propiedades anteriores |
| Componentes | React Testing Library | Estados de cada pantalla: sin cámara, seña desconocida, traduciendo, error de backend |
| Contrato | MSW | Respuestas simuladas del backend para que el frontend no dependa de él |
| E2E | Playwright + Electron | El recorrido de la demo: traducir 3 señas → frase → voz, y gesto → flujo de 4 pasos |
| Accesibilidad | axe-core en las pruebas de componentes | Sin violaciones de nivel serio |

Hook de Kiro sugerido: al guardar archivos de `src/renderer/**`, correr `vitest related` sobre los archivos cambiados.

## Traceability

Mapa de pantallas a requisitos. Ajusta los IDs a los de `requirements.md`.

| Requisito | Pantalla o componente |
|---|---|
| R1 · Capturar puntos clave sin guardar video | `CameraFeed`, `useLandmarks`, nota de privacidad en Registrar |
| R2 · Reconocer señas y rechazar las desconocidas | Traducir: `GlossLine`, `NeighborsList` |
| R3 · Traducir glosas a español natural y leerlas | Traducir: `TranslationPanel`, `tts.ts` |
| R4 · Registrar señas nuevas con 5 muestras | Registrar |
| R5 · Consultar y filtrar la biblioteca de señas | Biblioteca |
| R6 · Asociar gestos a acciones y flujos y ejecutarlos con seguridad | Atajos, Editor de flujo, `actionRunner.ts` |
