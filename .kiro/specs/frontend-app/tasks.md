# Implementation Plan: frontend-app

## Overview
Interfaz de escritorio de Señas Vivas basada en el diseño de Figma. Las tareas 1 a 12 están hechas y verificadas
(`tsc`, `eslint`, `vitest` y `vite build` sin errores). Las tareas 13 a 15 dependen del backend y siguen abiertas.

## Task Dependency Graph
```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2", "3"] },
    { "id": 2, "tasks": ["4", "6.1", "6.2"] },
    { "id": 3, "tasks": ["5", "7", "8", "9", "10", "11"] },
    { "id": 4, "tasks": ["12", "13", "14"] },
    { "id": 5, "tasks": ["15"] }
  ]
}
```

## Tasks

- [x] 1. Crear el proyecto Vite React-TS estricto en `frontend/` con CSS Modules, rutas y animaciones
  - _Requisitos: 8.1_
- [x] 2. Tokens de diseño de Figma, tipografías locales y estilos globales
  - _Requisitos: 8.2, 9.2_
- [x] 3. Sistema de íconos SVG (Figma + dibujados con el mismo trazo)
  - _Requisitos: 9.3_
- [x] 4. Componentes base: botón, interruptor, casilla, segmentado, pestañas, campo, selector y barra
  - _Requisitos: 8.1, 9.2_
- [x] 5. Estructura de la app: menú lateral, encabezado de página, transiciones y avisos
  - _Requisitos: 1.7, 8.1_
- [x] 6. Cámara real del dispositivo
  - [x] 6.1 `camera/useCamera.ts` y `CamaraContext`: permiso, lista de cámaras, cambio de cámara y errores en español
  - [x] 6.2 `CameraView` y `SelectorCamara` con respaldo del esqueleto de ejemplo
  - _Requisitos: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_
- [x] 7. Pantalla Traducir
  - _Requisitos: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_
- [x] 8. Pantalla Registrar seña
  - _Requisitos: 3.1, 3.2, 3.3, 3.4_
- [x] 9. Pantallas Biblioteca y Atajos con gestos, con la lógica de filtros y conteos probada
  - _Requisitos: 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 5.4_
- [x] 10. Editor de flujo (pasos) y Nuevo atajo (aplicación, navegador y otros tipos)
  - _Requisitos: 6.1, 6.2, 7.1, 7.2, 7.3_
- [x] 11. Editor visual de flujo: paleta, lienzo con nodos arrastrables, zoom e inspector
  - _Requisitos: 6.3, 6.4, 6.5_
- [x] 12. Pruebas de la lógica pura (`lib/`) y de los errores de cámara
  - _Requisitos: 1.3, 4.2, 6.1, 7.2_
- [x] 13. Segmentación de señas con MediaPipe y puntos clave reales (`camera/holistic.ts`, `segmenter.ts`)
  - _Requisitos: 1.6_
- [x] 14. Cliente HTTP y mocks desde `contracts/openapi.yaml` (`api/types.ts`, `client.ts`, `mocks.ts`)
  - _Requisitos: 2.2, 3.3_
- [ ] 15. Conectar Traducir, Registrar y Biblioteca con el backend real (punto de control 3:15)
  - _Requisitos: 2.1, 3.3, 4.1_

## Notes
- La app arranca vacía: no hay señas, atajos, flujos ni traducciones inventadas. Los datos de ejemplo de `src/data/mock.ts` solo se cargan con `VITE_DATOS_DEMO=true`.
- El diseño incluye acciones del sistema (abrir aplicaciones y comandos). El frontend solo las simula.

