# Marco de trabajo: tres partes independientes

Este documento explica cómo se reparte Señas Vivas entre las tres personas del equipo para que cada una
trabaje sin esperar a las demás. La regla que lo hace posible: **contrato primero**. Las tres partes solo
se comunican por `contracts/openapi.yaml` (HTTP) y por dos funciones compartidas del backend.

```
                 contracts/openapi.yaml  (lo firman los tres a las 2:30)
                ┌──────────────┴──────────────┐
                │ HTTP                        │ HTTP
   ┌────────────▼───────────┐   ┌─────────────▼──────────────────────────────┐
   │ Persona 1 · Frontend   │   │ backend/  (FastAPI, un solo proceso)        │
   │ frontend/              │   │  ┌─────────────────────┐ ┌────────────────┐ │
   │ cámara, MediaPipe,     │   │  │ Persona 2 · Traductor│ │ Persona 3 ·    │ │
   │ pantallas, voz, mocks  │   │  │ backend/lsc/, ml/   │ │ Gestos         │ │
   └────────────────────────┘   │  │ backend/core/       │ │ backend/       │ │
                                │  │                     │◄┤ playground/    │ │
                                │  │  embed()  qdrant.*  │ │                │ │
                                │  └─────────────────────┘ └────────────────┘ │
                                └─────────────────────────────────────────────┘
```

## Qué es de quién

| | Persona 1 · Frontend | Persona 2 · Backend Traductor | Persona 3 · Backend Gestos |
| --- | --- | --- | --- |
| Spec de Kiro | `.kiro/specs/frontend-app/` | `.kiro/specs/lsc-core/` | `.kiro/specs/playground-acciones/` |
| Carpetas | `frontend/` | `backend/core/`, `backend/lsc/`, `ml/`, `backend/main.py` | `backend/playground/` |
| Pruebas | `frontend/src/**/*.test.ts` | `backend/tests/lsc/` | `backend/tests/playground/` |
| Rama | `feat/frontend-app` | `feat/lsc-core` | `feat/playground-acciones` |
| Steering que le aplica | `contrato-api.md` (en `src/api/`) | `contrato-api.md`, `dominio-lsc.md` | `contrato-api.md`, `seguridad-acciones.md` |
| Skills útiles | `revisar-accesibilidad-sorda` | `nuevo-endpoint`, `cargar-datos-demo` | `nuevo-endpoint` |
| Hooks que le corren | `lint-frontend` | `pruebas-backend`, `evaluar-modelo` | `pruebas-backend`, `seguridad-playground` |
| Módulos del producto | Las 6 pantallas | Conversar, Enseñar, Practicar, Deletreo | Playground |

Archivos compartidos (se cambian solo avisando por el chat del equipo): `contracts/openapi.yaml`,
`backend/core/*`, `backend/main.py`, `.env.example`, `.kiro/steering/*`.

## Interfaces entre partes

1. **Frontend ↔ backend:** solo HTTP, según `contracts/openapi.yaml`. El frontend nunca importa código del backend.
2. **Gestos → Traductor:** el playground usa dos cosas de la Persona 2, y nada más:
   - `backend/lsc/encoder.py` → `embed(secuencia)` devuelve 128 números con norma 1.
   - `backend/core/qdrant.py` → `guardar(...)` y `buscar(...)` con filtros.
3. **Traductor → Gestos:** ninguna. `backend/lsc/` no importa nada de `backend/playground/`.
4. **Datos:** colecciones separadas en Qdrant. `senas_lsc` es de la Persona 2; `gestos_personales` es de la
   Persona 3. Ninguna escribe en la colección de la otra.

## Cómo trabaja cada persona sin esperar

### Persona 1 · Frontend
- **Desbloqueo:** `frontend/src/api/mocks.ts`. Desde el minuto 30 toda la app funciona con mocks.
- **Orden:** tareas 1 → 2 → 3 → 4 de su spec (cámara y segmentación), después las páginas Conversar, Enseñar
  y Playground, y al final Practicar y Deletreo.
- **Entrega a los demás:** a las 3:15, una secuencia real de puntos clave guardada en
  `backend/tests/fixtures/` para que el backend pruebe con datos de verdad.
- **No hace:** lógica de reconocimiento ni llamadas a AWS desde el navegador.

### Persona 2 · Backend Traductor (lsc-core)
- **Desbloqueo propio:** secuencias sintéticas en `backend/tests/fixtures/` y el plan B del codificador.
- **Prioridad absoluta:** tareas 1 a 3 (`core/`, `normalizer.py`, `encoder.embed` con plan B), porque
  desbloquean a la Persona 3. Meta: listas antes de las 3:00.
- **Después:** `/reconocer` → `/senas` → `/frase` → `/voz` → datos de demo → `/practicar` → `/deletrear`.
- **Entrega a los demás:** `embed` y `core.qdrant` estables; las 20 señas de demo cargadas.
- **No hace:** nada en `backend/playground/` ni en `frontend/`.

### Persona 3 · Backend Gestos (playground-acciones)
- **Desbloqueo propio:** las tareas 1 a 4 (modelos, validación, ejecutores, confirmación e historial) no
  necesitan ni el codificador ni Qdrant. Se prueban solas con webhooks simulados.
- **Si `embed` aún no existe:** usar temporalmente un `embed` falso con la misma firma dentro de las pruebas,
  nunca copiando código de `backend/lsc/`.
- **Después:** gestos con `embed` real (tarea 5), router (tarea 6), pipeline AYUDA (tarea 7).
- **No hace:** escribir en `senas_lsc`, ejecutar comandos del sistema operativo, ni cambiar `backend/lsc/`.

## Puntos de sincronización

| Hora | Quién | Qué |
| --- | --- | --- |
| 2:30 | Los tres | Contrato congelado. Después, solo cambios que agregan campos opcionales, con la skill `nuevo-endpoint` |
| 3:00 | P2 → P3 | `embed` (plan B) y `core.qdrant` en `main` |
| 3:15 | P1 ↔ P2 | El frontend llama `/reconocer` real; P1 entrega una secuencia real como fixture |
| 3:30 | Los tres | Merge a `main` y primera entrega |
| 4:00 | P1 ↔ P3 | Playground de punta a punta con el pipeline AYUDA |
| 4:45 | Los tres | Congelamiento. Solo modo Bug Fix |

Cada merge a `main` se hace después de que los hooks de pruebas estén en verde.

## Flujo con Kiro (igual para los tres)

1. Abrir su spec y revisar `requirements.md` (ya está en borrador, en EARS).
2. Pedir a Kiro que complete `design.md` y revisarlo antes de pasar a `tasks.md`.
3. Ejecutar las tareas una por una con "Start task" desde `tasks.md`. El hook `verificar-tarea` exige pruebas en verde.
4. Chat en modo **Supervised**; **Bug Fix** después de las 4:45; **Plan** para decisiones que tocan otra parte.
5. Antes de entregar, la skill `documentar-uso-kiro` actualiza el README.

## Pendientes de configuración

- **`.kiro/settings/mcp.json`:** Kiro no me dejó escribirlo por una regla de permisos. Créalo a mano
  (paleta de comandos → *Kiro: Open workspace MCP config (JSON)*) con este contenido:

  ```json
  {
    "mcpServers": {
      "aws-docs": {
        "command": "uvx",
        "args": ["awslabs.aws-documentation-mcp-server@latest"],
        "env": { "FASTMCP_LOG_LEVEL": "ERROR" },
        "disabled": false,
        "autoApprove": []
      },
      "qdrant-memoria": {
        "command": "uvx",
        "args": ["mcp-server-qdrant"],
        "env": {
          "QDRANT_URL": "http://localhost:6333",
          "COLLECTION_NAME": "memoria-proyecto",
          "EMBEDDING_MODEL": "sentence-transformers/all-MiniLM-L6-v2"
        },
        "disabled": false,
        "autoApprove": ["qdrant-find"]
      }
    }
  }
  ```

  `qdrant-memoria` es la memoria del equipo (decisiones, glosario, problemas resueltos), no el almacén de
  señas. Si no aporta en el ensayo, pónganlo en `"disabled": true`.
- **Powers** (no quedan en `.kiro`, se documentan en el README): AWS Core para Bedrock y Polly, y
  Siteimprove Accessibility para revisar los componentes React.
- **`scripts/guardia_comandos.py`** está vacío: mientras no se implemente, el hook `proteger-comandos` deja pasar todo.
