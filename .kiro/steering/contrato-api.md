---
inclusion: fileMatch
fileMatchPattern: ["backend/**/*.py", "frontend/src/api/**/*.ts", "contracts/**"]
---
# Contrato de la API

El contrato es la fuente de verdad: #[[file:contracts/openapi.yaml]]

## Reglas
- Si una tarea necesita cambiar un endpoint, primero se cambia `contracts/openapi.yaml`, después el código.
- Un cambio al contrato se avisa al equipo, porque las tres specs dependen de él. Preferir cambios que
  agregan campos opcionales sobre cambios que rompen.
- Los modelos Pydantic de `backend/core/schemas.py` y los tipos de `frontend/src/api/types.ts` reflejan el
  contrato campo por campo, con los mismos nombres.
- Los mocks de `frontend/src/api/mocks.ts` devuelven ejemplos válidos según el contrato.

## Endpoints previstos
| Método y ruta | Dueño | Para qué |
| --- | --- | --- |
| `POST /reconocer` | Backend LSC | Secuencia de puntos clave → 3 glosas más cercanas o "desconocida" |
| `POST /frase` | Backend LSC | Lista de glosas → frase en español (Bedrock) |
| `POST /voz` | Backend LSC | Texto → audio (Polly) |
| `POST /senas` | Backend LSC | 5 grabaciones + glosa → seña pendiente |
| `GET /senas` | Backend LSC | Vocabulario con estado |
| `POST /senas/{id}/validar` | Backend LSC | Validación comunitaria (trabajo futuro: existe, pero el frontend no lo usa) |
| `POST /practicar` | Backend LSC | Intento de un oyente → puntaje y diagnóstico |
| `POST /deletrear` | Backend LSC | Puntos de la mano → letras y palabra sugerida |
| `POST /gestos` | Playground | 5 grabaciones → gesto personal |
| `POST /gestos/reconocer` | Playground | Secuencia → gesto personal y acción a ejecutar |
| `PUT /gestos/{id}/accion` | Playground | Asociar una acción a un gesto |
| `POST /acciones/{id}/ejecutar` | Playground | Ejecutar (con confirmación si aplica) |
| `GET /acciones/historial` | Playground | Historial del usuario |

## Errores
Todas las respuestas de error usan `{ "codigo": "...", "mensaje": "..." }` con el mensaje en español.
