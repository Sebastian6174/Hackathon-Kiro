# Frontend · Señas Vivas

React + Vite + TypeScript estricto. Diseño tomado de Figma «Señas Vivas — Pantallas de escritorio».
Spec: `.kiro/specs/frontend-app/`.

## Ejecutar
```powershell
npm --prefix frontend install
npm --prefix frontend run dev      # http://localhost:5173
```
Al abrir Traducir o Registrar seña, el navegador pide permiso para la cámara. Pulsa «Permitir».
El menú de la esquina superior derecha del panel de cámara permite elegir otra cámara.

## Modelos de MediaPipe (sin CDN)
Los puntos clave se calculan en el navegador con `@mediapipe/tasks-vision`. Todo se sirve desde `public/models` (sin CDN):

| Archivo | Tamaño | Git |
| --- | --- | --- |
| `holistic_landmarker.task` | 13 MB | Sí |
| `hand_landmarker.task` y `pose_landmarker_lite.task` (respaldo si Holistic no carga) | 7,5 y 5,5 MB | Sí |
| `wasm/` | 62 MB | No: se copia desde `node_modules` |

Los `.task` pesan menos de 20 MB cada uno, así que se suben al repositorio y la demo funciona sin internet. El `wasm/` se genera desde la dependencia, por eso no se versiona.

Para dejarlos de nuevo en su sitio (se ejecuta solo con `npm install`):

```powershell
npm --prefix frontend run modelos             # copia wasm/ y descarga los .task que falten
node frontend/scripts/modelos.mjs --forzar    # vuelve a descargar los .task
```

Origen de los modelos: `https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task`.

## Comandos
| Comando | Qué hace |
| --- | --- |
| `npm --prefix frontend run dev` | Servidor de desarrollo |
| `npm --prefix frontend run build` | Revisa tipos y compila a `frontend/dist` |
| `npm --prefix frontend run test` | Pruebas con vitest |
| `npm --prefix frontend run lint` | eslint |

## Estructura
```
src/
  App.tsx, main.tsx     Rutas (HashRouter) y proveedores
  pages/                Traducir, RegistrarSena, Biblioteca, Atajos, EditorFlujo, NuevoAtajo, EditorVisualFlujo, Ajustes
  components/
    layout/             Menú lateral, encabezado, transiciones, avisos
    ui/                 Botón, interruptor, casilla, pestañas, campos, selector, barra
    camara/             Panel de cámara, selector de cámara, esqueleto de ejemplo
    icons/Icon.tsx      Íconos SVG con currentColor
  camera/               useCamera (cámara real), CamaraContext, MediaPipe (holistic.ts), segmentación (segmenter.ts) y useSignCapture
  state/AppState.tsx    Estado compartido con datos de ejemplo
  data/mock.ts          Datos copiados del diseño
  lib/                  Lógica pura con pruebas
  styles/               tokens.css (colores de Figma) y global.css
  assets/figma/         SVG y captura de referencia exportados de Figma
```

## Estado
- Las 7 pantallas del diseño funcionan. La app arranca vacía, sin datos inventados.
  Para ver el diseño con señas, atajos y flujos de ejemplo, crea `frontend/.env` con `VITE_DATOS_DEMO=true` y reinicia `npm run dev`.
- La cámara es real. Los puntos clave (MediaPipe) y la segmentación ya funcionan (tarea 13); las pantallas aún no los envían al backend (tarea 15).
- Nada se guarda ni se envía: el video solo se muestra en la ventana.
