---
inclusion: always
---
# Estructura del repositorio y dueños

La separación es estricta: cada persona trabaja en su carpeta y en su spec. Lo compartido
(`contracts/`, `backend/core/`) solo se cambia avisando al equipo.

```
.kiro/                  Steering, specs, hooks, skills y MCP (se sube al repo)
contracts/openapi.yaml  Contrato de la API. Fuente de verdad para las tres specs      → Todos
frontend/               React + Vite + MediaPipe. Solo presentación y captura        → Frontend
  src/api/              Cliente HTTP tipado y mocks generados desde el contrato
  src/camera/           Cámara, MediaPipe Holistic y segmentación de señas
  src/components/       Componentes reutilizables
  src/pages/            Inicio, Conversar, Enseñar, Practicar, Deletreo, Playground
  src/speech/           Lectura en voz alta
backend/
  main.py               App FastAPI que monta los routers                             → Backend LSC
  core/                 Configuración, cliente de Qdrant y esquemas comunes          → Backend LSC
  lsc/                  Reconocer, enseñar, practicar, deletrear, glosas a frase     → Backend LSC
  playground/           Gestos personales y motor de acciones                        → Playground
  tests/                Pruebas pytest, una carpeta por módulo
ml/                     Entrenamiento y evaluación del codificador y de letras       → Backend LSC
docker-compose.yml      Qdrant
```

## Fronteras entre partes
- `frontend/` nunca importa nada de `backend/` ni de `ml/`; solo habla por HTTP según el contrato.
- `backend/playground/` usa el codificador a través de `backend/lsc/encoder.py` (función `embed`) y
  Qdrant a través de `backend/core/qdrant.py`. No toca la colección `senas_lsc`.
- `backend/lsc/` no importa nada de `backend/playground/`.
- `ml/` importa `backend/lsc/normalizer.py`; el backend no importa código de entrenamiento.

## Convenciones
- Python: archivos y funciones en `snake_case`, clases en `PascalCase`, tipado en todas las firmas.
- TypeScript: componentes y páginas en `PascalCase.tsx`, hooks como `useAlgo.ts`, el resto en `camelCase.ts`.
- Rutas HTTP en español y en minúscula: `/reconocer`, `/senas`, `/practicar`, `/deletrear`, `/gestos`, `/acciones`.
- Cada archivo nuevo empieza con un comentario que dice a qué tarea de qué spec pertenece.
- Ramas: `main` siempre funciona; cada persona trabaja en `feat/<spec>` y hace merge en los puntos de control.
