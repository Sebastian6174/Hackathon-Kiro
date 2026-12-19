# Diseño: playground-acciones

> TODO (2:00–2:30): pedir a Kiro que complete este diseño a partir de `requirements.md` y revisarlo antes de generar `tasks.md`.

## Resumen
Router FastAPI propio montado en `backend/main.py`. Motor de acciones con lista blanca y ejecutores aislados.

## Arquitectura
```
POST /gestos            ─► lsc.encoder.embed ×5 ─► core.qdrant.guardar(gestos_personales, usuario_id)
POST /gestos/reconocer  ─► embed ─► core.qdrant.buscar(gestos_personales, usuario_id) ─► umbral 0,85
PUT  /gestos/{id}/accion ─► modelos (lista blanca) ─► validacion (URLs seguras) ─► guardar
POST /acciones/{id}/ejecutar ─► confirmacion ─► ejecutores/{texto,url,webhook,pipeline} ─► historial
```

## Componentes
| Archivo | Responsabilidad |
| --- | --- |
| `gestos.py` | Registrar y reconocer gestos personales |
| `modelos.py` | Modelos Pydantic de acción con unión discriminada por `tipo` |
| `validacion.py` | Reglas de URL y límites de pipeline |
| `ejecutores/*.py` | Un ejecutor por tipo |
| `confirmacion.py` | Primera ejecución de webhook y pipeline |
| `historial.py` | Registro de ejecuciones |
| `demo_ayuda.py` | Carga del pipeline de demo |
| `router.py` | Endpoints |

## Decisiones
- Mientras `embed` de lsc-core no esté listo, usar el plan B con la misma firma.
- TODO: dónde se guardan acciones e historial (SQLite en `backend/data/` o payload de Qdrant).
- TODO: identificación de usuario en el MVP (encabezado `X-Usuario-Id` fijo).

## Manejo de errores
- TODO: webhook caído, tiempo máximo, acción inexistente, gesto sin acción.

## Pruebas
- TODO: `pytest` para lista blanca, URLs prohibidas, tiempo máximo de pipeline, confirmación e historial. Webhooks simulados, sin red.
