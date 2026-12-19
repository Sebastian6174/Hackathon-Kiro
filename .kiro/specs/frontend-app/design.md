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

## Decisiones
- No se envía la cara en el MVP; solo pose y manos.
- TODO: router (React Router o estado simple).
- TODO: manejo de estado (estado local + contexto, sin librería extra salvo que se justifique).

## Modelo de datos
TODO: copiar de `contracts/openapi.yaml` los esquemas `Cuadro`, `Secuencia`, `ResultadoReconocer`, `Accion`.

## Manejo de errores
- TODO: cámara negada, MediaPipe no carga, backend caído (modo demo), tiempo máximo de 3 s.

## Pruebas
- TODO: `vitest` para `segmenter.ts` (cortes por pausa y descarte de segmentos cortos) y `client.ts` (caída a mocks).
