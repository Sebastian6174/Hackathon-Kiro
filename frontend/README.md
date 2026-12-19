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
  camera/               useCamera (cámara real), CamaraContext, segmentación (pendiente)
  state/AppState.tsx    Estado compartido con datos de ejemplo
  data/mock.ts          Datos copiados del diseño
  lib/                  Lógica pura con pruebas
  styles/               tokens.css (colores de Figma) y global.css
  assets/figma/         SVG y captura de referencia exportados de Figma
```

## Estado
- Las 7 pantallas del diseño funcionan. La app arranca vacía, sin datos inventados.
  Para ver el diseño con señas, atajos y flujos de ejemplo, crea `frontend/.env` con `VITE_DATOS_DEMO=true` y reinicia `npm run dev`.
- La cámara es real. Los puntos clave (MediaPipe) y las llamadas al backend siguen pendientes (tareas 13 a 15).
- Nada se guarda ni se envía: el video solo se muestra en la ventana.
